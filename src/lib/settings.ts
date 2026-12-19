import { chmodSync, readFileSync, renameSync, writeFileSync, unlinkSync } from 'node:fs'
import { CONFIG_FILE } from './paths'

/** Image-editing model: must accept an input image and return an edited image. */
export const DEFAULT_IMAGE_MODEL = 'google/gemini-nano-banana-3'
/** Text+vision model used for outfit planning, palettes, colour scans and descriptions. */
export const DEFAULT_VISION_MODEL = 'google/gemini-3.8-flash'

/**
 * Image editing can route through fal.ai instead of OpenRouter. Planning and vision always
 * stay on OpenRouter: fal hosts image models, not chat models that return strict JSON.
 */
export type ImageProvider = 'openrouter' | 'fal'
export const IMAGE_PROVIDERS: ImageProvider[] = ['openrouter', 'fal']
/** $0.005 per megapixel of input *and* output, so ~$0.010 for a 1 MP edit. */
export const DEFAULT_FAL_MODEL = 'fal-ai/flux-2/flash/edit'

/**
 * Rough OpenRouter cost per generated image, for models we have prices for
 * (checked 2026-12-15). Output tokens dominate: one image is a fixed ~1290 output
 * tokens on the Gemini flash-image family, so $30/M output ≈ $0.039 per image.
 * Unknown models return null and the UI simply omits the estimate.
 */
const PER_IMAGE_USD: Record<string, number> = {
  'google/gemini-nano-banana-3': 0.041,
  'google/gemini-nano-banana-2.1': 0.041,
  'google/gemini-nano-banana-2.1:batch': 0.02,
  'google/gemini-3.1-flash-lite-image': 0.039,
  'google/gemini-3.1-flash-lite-image:batch': 0.02,
  'google/gemini-2.5-flash-image': 0.039,
  'google/gemini-3.1-flash-image': 0.078,
  'google/gemini-3.1-flash-image-preview': 0.078,
  'google/gemini-3-pro-image': 0.158,
  'google/gemini-3-pro-image-preview': 0.158,
  'openai/gpt-5.4-image-2': 0.05,
  // fal: see FAL_MODELS below. Megapixel-priced models are costed as a 1 MP edit.
  'fal-ai/flux-2/flash/edit': 0.01,
  'fal-ai/flux-2/edit': 0.024,
  'fal-ai/flux-2-pro/edit': 0.03,
  'fal-ai/flux-2-max/edit': 0.03,
  'fal-ai/flux-pro/kontext': 0.04,
  'fal-ai/nano-banana/edit': 0.04,
  'fal-ai/nano-banana-2/edit': 0.08,
  'google/nano-banana-2.1/edit': 0.04,
  'fal-ai/nano-banana-pro/edit': 0.15,
  'fal-ai/bytedance/seedream/v4.5/edit': 0.04,
  'fal-ai/bytedance/seedream/v5/lite/edit': 0.035,
  'ideogram/v4.6/edit': 0.03,
}

/**
 * fal image-edit endpoints offered in the Profile picker.
 *
 * Every id here was checked against fal.ai/models before being listed, because a wrong id
 * fails only at generation time, after a batch has already started. Prices come from each
 * model's own fal page and are approximate: fal bills several of these per megapixel, so
 * the figure is what a roughly 1 MP edit costs. Confirm on fal before a large batch.
 *
 * Purpose-built virtual try-on endpoints (FASHN, Bria, CatVTON) are deliberately absent.
 * They take a garment photograph rather than a text prompt, so they cannot accept the
 * written outfit brief this app produces.
 */
export type FalModelOption = {
  id: string
  label: string
  /** Approximate USD for one ~1 MP edit; null when fal does not publish a flat figure. */
  usd: number | null
  note: string
}

export const FAL_MODELS: FalModelOption[] = [
  { id: 'fal-ai/flux-2/flash/edit', label: 'FLUX.2 Flash Edit', usd: 0.01,
    note: 'Cheapest. The current default.' },
  { id: 'fal-ai/flux-2/edit', label: 'FLUX.2 Edit', usd: 0.024,
    note: 'Full FLUX.2 rather than the flash variant.' },
  { id: 'fal-ai/flux-2-pro/edit', label: 'FLUX.2 [pro] Edit', usd: 0.03,
    note: 'Multi-reference editing; stronger prompt adherence.' },
  { id: 'fal-ai/flux-2-max/edit', label: 'FLUX.2 [max] Edit', usd: 0.03,
    note: 'Highest FLUX.2 tier; cost rises with resolution.' },
  { id: 'fal-ai/flux-pro/kontext', label: 'FLUX.1 Kontext [pro]', usd: 0.04,
    note: 'Built for in-context edits that leave the rest of the frame alone.' },
  { id: 'fal-ai/nano-banana/edit', label: 'Nano Banana Edit', usd: 0.04,
    note: 'Google. Close kin to the OpenRouter model this app used by default.' },
  { id: 'fal-ai/nano-banana-2/edit', label: 'Nano Banana 2 Edit', usd: 0.08,
    note: 'Newer Google generation.' },
  { id: 'google/nano-banana-2.1/edit', label: 'Nano Banana 2.1 Edit', usd: 0.04,
    note: 'Latest Nano Banana; note the google/ prefix.' },
  { id: 'fal-ai/nano-banana-pro/edit', label: 'Nano Banana Pro Edit', usd: 0.15,
    note: 'Most expensive here. Highest fidelity of the Google line.' },
  { id: 'fal-ai/bytedance/seedream/v4.5/edit', label: 'Seedream 4.5 Edit', usd: 0.04,
    note: 'ByteDance. Strong on people and clothing.' },
  { id: 'fal-ai/bytedance/seedream/v5/lite/edit', label: 'Seedream 5.0 Lite Edit', usd: 0.035,
    note: 'Newer Seedream, cheaper than 4.5.' },
  { id: 'ideogram/v4.6/edit', label: 'Ideogram 4.6 Edit', usd: 0.03,
    note: 'Ideogram image-to-image editing.' },
  { id: 'fal-ai/qwen-image-edit', label: 'Qwen Image Edit', usd: null,
    note: 'Alibaba. fal does not publish a flat per-image price.' },
]

export function perImageCost(model: string): number | null {
  return PER_IMAGE_USD[model] ?? null
}

export type Settings = {
  openrouterKey: string | null
  imageModel: string
  visionModel: string
  /** Where the key came from, so the Profile page can explain itself. */
  keySource: 'profile' | 'environment' | 'none'
  imageProvider: ImageProvider
  falKey: string | null
  falModel: string
  falKeySource: 'profile' | 'environment' | 'none'
  /** Opt-in: compare each generated look against the source photo for body-shape drift. */
  figureCheck: boolean
}

export type StoredSettings = {
  openrouterKey?: string
  imageModel?: string
  visionModel?: string
  imageProvider?: ImageProvider
  falKey?: string
  falModel?: string
  figureCheck?: boolean
}

const MODEL_PATTERN = /^[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~:-]+)+$/
const KEY_PATTERN = /^sk-or-[A-Za-z0-9._~-]{16,200}$/
/**
 * Zero-width characters and BOMs ride along with pasted secrets and are invisible in the
 * field, so strip them rather than rejecting a key the owner cannot see anything wrong with.
 */
const INVISIBLE = /[\u200b-\u200f\u2028\u2029\ufeff]/g
/** Anything that cannot legally sit in an Authorization header. */
const UNSAFE_IN_HEADER = /[\s\u0000-\u001f\u007f]/

function readStored(): StoredSettings {
  try {
    const parsed: unknown = JSON.parse(readFileSync(CONFIG_FILE, 'utf8'))
    return parsed && typeof parsed === 'object' ? (parsed as StoredSettings) : {}
  } catch {
    return {}
  }
}

export function loadSettings(): Settings {
  const stored = readStored()
  const fromEnv = process.env.OPENROUTER_API_KEY?.trim() || null
  const fromProfile = typeof stored.openrouterKey === 'string' && stored.openrouterKey.trim()
    ? stored.openrouterKey.trim()
    : null
  const falEnv = process.env.FAL_KEY?.trim() || null
  const falProfile = typeof stored.falKey === 'string' && stored.falKey.trim() ? stored.falKey.trim() : null
  return {
    openrouterKey: fromProfile ?? fromEnv,
    imageModel: typeof stored.imageModel === 'string' && stored.imageModel ? stored.imageModel : DEFAULT_IMAGE_MODEL,
    visionModel: typeof stored.visionModel === 'string' && stored.visionModel ? stored.visionModel : DEFAULT_VISION_MODEL,
    keySource: fromProfile ? 'profile' : fromEnv ? 'environment' : 'none',
    imageProvider: stored.imageProvider === 'fal' ? 'fal' : 'openrouter',
    falKey: falProfile ?? falEnv,
    falModel: typeof stored.falModel === 'string' && stored.falModel ? stored.falModel : DEFAULT_FAL_MODEL,
    falKeySource: falProfile ? 'profile' : falEnv ? 'environment' : 'none',
    // Off unless explicitly switched on: it adds a paid vision call per generated look.
    figureCheck: stored.figureCheck === true,
  }
}

/** The model actually used for image edits, whichever provider is selected. */
export function activeImageModel(settings = loadSettings()): string {
  return settings.imageProvider === 'fal' ? settings.falModel : settings.imageModel
}

/**
 * Check only what we can genuinely know is wrong. fal's secret body is opaque and its format
 * has already changed once (`<id>:<secret>` became `fal_sk_…`), so pattern-matching the body
 * can only produce false rejections of valid keys. fal itself is the real authority — the
 * Profile "Test connection" button asks it. Here we reject just the things that are certainly
 * not a usable key: empty, header-breaking characters, an absurd length, or the other
 * provider's key pasted into the wrong field.
 */
export function validateFalKey(key: string): string {
  const trimmed = key.replace(INVISIBLE, '').trim()
  if (!trimmed) throw new Error('Enter your fal API key.')
  if (trimmed.startsWith('sk-or-')) {
    throw new Error('That is an OpenRouter key. Paste your fal key in this field instead.')
  }
  if (UNSAFE_IN_HEADER.test(trimmed)) {
    throw new Error('That fal key contains a space or line break. Copy it again without surrounding text.')
  }
  if (trimmed.length < 12 || trimmed.length > 400) {
    throw new Error(`That fal key looks the wrong length (${trimmed.length} characters).`)
  }
  return trimmed
}

/** The key for whichever image provider is selected, with a message naming what is missing. */
export function requireImageKey(): { provider: ImageProvider; key: string; model: string } {
  const settings = loadSettings()
  if (settings.imageProvider === 'fal') {
    if (!settings.falKey) throw new Error('Add your fal API key in Profile before generating images.')
    return { provider: 'fal', key: settings.falKey, model: settings.falModel }
  }
  if (!settings.openrouterKey) {
    throw new Error('Add your OpenRouter API key in Profile before generating anything.')
  }
  return { provider: 'openrouter', key: settings.openrouterKey, model: settings.imageModel }
}

/** Never send the stored key back to the browser; show only enough to recognise it. */
export function maskKey(key: string | null): string | null {
  if (!key) return null
  return key.length <= 12 ? '••••' : key.slice(0, 8) + '…' + key.slice(-4)
}

export function validateKey(key: string): string {
  const trimmed = key.trim()
  if (!KEY_PATTERN.test(trimmed)) {
    throw new Error('That does not look like an OpenRouter key (expected sk-or-…).')
  }
  return trimmed
}

export function validateModel(model: string, field: string): string {
  const trimmed = model.trim()
  if (!MODEL_PATTERN.test(trimmed) || trimmed.length > 120) {
    throw new Error(`Enter a valid ${field} as provider/model, for example ${DEFAULT_IMAGE_MODEL}.`)
  }
  return trimmed
}

/** Write config.json atomically with 0600 so the key is owner-readable only. */
export function saveSettings(update: StoredSettings) {
  const next: StoredSettings = { ...readStored(), ...update }
  if (update.openrouterKey === '') delete next.openrouterKey
  const temp = CONFIG_FILE + '.tmp'
  writeFileSync(temp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 })
  try {
    chmodSync(temp, 0o600)
    renameSync(temp, CONFIG_FILE)
    chmodSync(CONFIG_FILE, 0o600)
  } catch (error) {
    try {
      unlinkSync(temp)
    } catch {
      // Already gone.
    }
    throw error
  }
}

export function requireKey(): string {
  const { openrouterKey } = loadSettings()
  if (!openrouterKey) {
    throw new Error('Add your OpenRouter API key in Profile before generating anything.')
  }
  return openrouterKey
}
