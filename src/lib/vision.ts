import { readFile } from 'node:fs/promises'
import { requestJson } from './openrouter'
import type { Palette } from './plan'
import type { Part } from './recipes'

export type ScanRow = {
  index: number
  label?: string
  name: string | null
  hex: string | null
  status: 'estimated' | 'unknown'
}
export type LookDescription = {
  summary: string
  style: string
  items: { type: string; colour: string | null; material: string | null; fit: string | null; details: string | null }[]
}

const NAME_PATTERN = /^[\p{L}\p{N}_ -]{2,36}$/u
const LABEL_PATTERN = /^[\p{L}\p{N}_ -]{2,60}$/u
const CONTROL_CHARS = /[\u0000-\u001f]/

export function parsePalette(raw: string): Palette {
  try {
    const data = JSON.parse(raw) as { colours?: unknown; reason?: unknown }
    const colours = data.colours
    const reason = data.reason
    if (
      !Array.isArray(colours) || colours.length < 3 || colours.length > 5 ||
      typeof reason !== 'string' || reason.length < 5 || reason.length > 240 ||
      colours.some((colour) => {
        const entry = colour as { name?: unknown; hex?: unknown }
        return (
          !entry || typeof entry !== 'object' ||
          typeof entry.name !== 'string' || !NAME_PATTERN.test(entry.name) ||
          typeof entry.hex !== 'string' || !/^#?[0-9a-fA-F]{6}$/.test(entry.hex)
        )
      })
    ) {
      throw new Error('Unexpected palette format.')
    }
    return {
      colours: (colours as { name: string; hex: string }[]).map((colour) => ({
        name: colour.name,
        hex: '#' + colour.hex.replace(/^#/, '').toLowerCase(),
      })),
      reason: reason.trim(),
    }
  } catch {
    throw new Error('Photo analysis did not return a usable palette. Please retry.')
  }
}

/** Send the consented upload to the vision model before any edits. */
export async function analyzePalette(photo: string): Promise<Palette> {
  const raw = await requestJson({
    prompt:
      'Look at this photo before designing any outfits. Suggest exactly four clothing colours ' +
      'that could complement the visible person, considering visible hair, complexion and overall contrast only where the image makes them clear. ' +
      'Do not infer ethnicity, medical information, personality or an objectively ideal colour season. ' +
      'Lighting, filters and display can distort colours. Return only JSON with keys ' +
      '"colours" (array of four objects with "name" and six-digit "hex"), and "reason" ' +
      '(one short qualified sentence explaining visible colour/contrast, mentioning lighting uncertainty). ' +
      'No markdown or other keys.',
    system: 'Assess visible photo colours to suggest clothing colours. Return JSON only.',
    image: photo,
    maxChars: 12_000,
    timeoutMs: 90_000,
    what: 'Photo analysis',
  })
  return parsePalette(raw)
}

/** Validate index-aligned, uncertain image estimates before showing them as swatches. */
export function parseLookScan(raw: string, parts: Part[] | number): ScanRow[] {
  const count = typeof parts === 'number' ? parts : parts.length
  try {
    const rows = (JSON.parse(raw) as { items?: unknown }).items
    if (!Array.isArray(rows) || rows.length > 12 || (count && rows.length !== count)) {
      throw new Error('Wrong number of garment results.')
    }
    return rows.map((entry, index) => {
      const row = (entry ?? {}) as { index?: unknown; visible?: unknown; name?: unknown; hex?: unknown; label?: unknown }
      if (typeof row !== 'object' || typeof row.index !== 'number' || row.index !== index || typeof row.visible !== 'boolean') {
        throw new Error('Results must follow the garment list in order.')
      }
      const visible = row.visible
      if (visible) {
        if (
          typeof row.name !== 'string' || !NAME_PATTERN.test(row.name) ||
          typeof row.hex !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(row.hex)
        ) {
          throw new Error('A visible garment needs a usable estimated colour.')
        }
      } else if ((row.name ?? null) !== null || (row.hex ?? null) !== null) {
        throw new Error('An uncertain garment must remain unknown.')
      }
      const result: ScanRow = {
        index,
        name: visible ? (row.name as string) : null,
        hex: visible ? (row.hex as string).toLowerCase() : null,
        status: visible ? 'estimated' : 'unknown',
      }
      if (count === 0) {
        if (typeof row.label !== 'string' || !LABEL_PATTERN.test(row.label)) {
          throw new Error('Discovered garments need a readable label.')
        }
        result.label = row.label
      }
      return result
    })
  } catch {
    throw new Error('Image analysis returned unusable garment colours. Please retry.')
  }
}

async function imageDataUrl(imageFile: string): Promise<string> {
  return 'data:image/png;base64,' + (await readFile(imageFile)).toString('base64')
}

/** Send one consented saved look, never the original upload, to inspect all garments. */
export async function analyzeLookColours(imageFile: string, parts: Part[]): Promise<ScanRow[]> {
  const labels = parts.map((part) => String(part.label ?? 'Unnamed garment'))
  const scope = labels.length
    ? 'Return exactly one entry for each numbered recipe item in order: ' + JSON.stringify(labels)
    : 'There is no saved recipe. Identify up to 12 distinct visible clothing or accessory items, ordered from upper body downwards. Do not list body parts.'
  const raw = await requestJson({
    prompt:
      scope +
      '. Inspect only the garments in this generated look, not skin, hair or background. ' +
      'For each clearly visible garment, estimate its dominant displayed colour and a six-digit hex based on the image; lighting and shading make this approximate. ' +
      'If absent, obscured, multi-coloured without a dominant colour, or too uncertain, set visible false, name null and hex null. ' +
      'Return JSON only: {"items":[{"index":0,"label":"garment name if no recipe",' +
      '"visible":true,"name":"colour name","hex":"#aabbcc"},...]}. ' +
      'Indices start at zero. No markdown, identity inference, or extra prose.',
    system: 'Inspect only visible clothing. Return strict JSON with uncertainties preserved.',
    image: await imageDataUrl(imageFile),
    maxChars: 12_000,
    timeoutMs: 90_000,
    what: 'Garment analysis',
  })
  return parseLookScan(raw, parts)
}

export function parseLookDescription(raw: string): LookDescription {
  let data: { summary?: unknown; style?: unknown; items?: unknown }
  try {
    data = JSON.parse(raw.trim()) as typeof data
  } catch {
    throw new Error('Outfit description was not valid JSON.')
  }
  const items = data.items
  if (typeof data !== 'object' || !Array.isArray(items) || items.length < 1 || items.length > 12 ||
      !items.every((row) => row && typeof row === 'object')) {
    throw new Error('Outfit description has invalid items.')
  }
  const text = (value: unknown, required = false, limit = 120): string | null => {
    if ((value === null || value === undefined) && !required) return null
    if (typeof value !== 'string' || !value.trim() || value.length > limit || CONTROL_CHARS.test(value)) {
      throw new Error('Outfit description contains an invalid detail.')
    }
    return value.trim()
  }
  return {
    summary: text(data.summary, true, 400) as string,
    style: text(data.style, true, 140) as string,
    items: (items as Record<string, unknown>[]).map((row) => ({
      type: text(row.type, true) as string,
      colour: text(row.colour),
      material: text(row.material),
      fit: text(row.fit),
      details: text(row.details),
    })),
  }
}

export async function analyzeLookDescription(imageFile: string, parts: Part[]): Promise<LookDescription> {
  const labels = parts.map((part) => part.label ?? '')
  const raw = await requestJson({
    prompt:
      'Describe ONLY the clothing and accessories visibly present in this generated outfit image. ' +
      'Recipe suggestions (not proof of actual pixels): ' + JSON.stringify(labels) + '. ' +
      'Give a useful concise fashion summary (one or two sentences), overall style, and 1-12 visible items from top to bottom. ' +
      'For each item provide type, displayed colour, apparent material or texture, fit or silhouette, and notable design details. ' +
      'Distinguish multiple similarly coloured garments. Do not guess brands, fabric composition, exact colour under different lighting, ' +
      'hidden garments, prices, body traits or identity; use null for uncertain fields. ' +
      'Return JSON only: {"summary":"...","style":"...","items":[' +
      '{"type":"...","colour":"... or null","material":"... or null",' +
      '"fit":"... or null","details":"... or null"}]}.',
    system: 'Inspect only visible clothing. Return strict JSON with uncertainties preserved.',
    image: await imageDataUrl(imageFile),
    maxChars: 12_000,
    timeoutMs: 90_000,
    what: 'Garment analysis',
  })
  return parseLookDescription(raw)
}
