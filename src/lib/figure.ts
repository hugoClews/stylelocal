import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { saveFigureCheck } from './db'
import { recordError } from './log'
import { requestJson } from './openrouter'
import { GALLERY } from './paths'
import { loadSettings } from './settings'

/**
 * Optional, off by default: compare a generated look against the source photograph and say
 * whether the person's build was preserved.
 *
 * This exists because a segmentation model cannot answer the question (the local one ran at 128x128,
 * where a face is twelve pixels across, and silhouette area cannot separate a wider body
 * from a voluminous garment — a bell-sleeved wrap measures nearly as wide as a caftan). A
 * vision model can be told to look past the clothing, which is the whole difficulty.
 *
 * It costs one extra vision call per look, which is why the owner opts in.
 */
const FIGURE_PROMPT =
  'Image 1 is an original photograph of a person. Image 2 is the same photograph after an AI ' +
  'clothing edit. Ignore every difference in clothing, colour, pattern, fabric and styling. ' +
  'Judge ONLY whether the person themselves is the same size and build in both images: height, ' +
  'weight, overall build, shoulder width, waist, hips and limb thickness. ' +
  'A loose, oversized, draped or voluminous garment is expected and is NOT by itself evidence of ' +
  'a different body — judge the body underneath, not how much room the clothing takes up. ' +
  'Answer false only when the person looks genuinely slimmer or larger, not merely differently dressed. ' +
  'Return strict JSON only: {"same_build": true or false, "note": "at most 20 words naming the ' +
  'difference, or an empty string when they match"}. No prose or markdown.'

type FigureAnswer = { same_build?: unknown; note?: unknown }

/** True when the owner has switched the check on and a source photo is available. */
export function figureCheckEnabled(): boolean {
  return loadSettings().figureCheck === true
}

/**
 * Compare one saved look against the photo it was generated from. Never throws: a failed
 * check must not affect the look itself, which is already saved and valid.
 */
export async function checkFigure(lookId: string, sourcePhoto: string): Promise<void> {
  const file = path.join(GALLERY, lookId + '.png')
  if (!existsSync(file)) return
  try {
    const generated = 'data:image/png;base64,' + (await readFile(file)).toString('base64')
    const raw = await requestJson({
      prompt: FIGURE_PROMPT,
      system: 'You compare two photographs of one person. Return JSON only.',
      images: [sourcePhoto, generated],
      maxChars: 2_000,
      timeoutMs: 90_000,
      what: 'Body match check',
    })
    const parsed = JSON.parse(raw) as FigureAnswer
    const matched = parsed.same_build === true
    const note = typeof parsed.note === 'string' ? parsed.note.trim() : ''
    saveFigureCheck(lookId, matched ? 'match' : 'drift', matched ? '' : note || 'The build looks different.')
  } catch (error) {
    // No verdict is recorded, so the look simply shows as unchecked rather than as drifted.
    recordError('Body match check', error, lookId)
  }
}

/** Fire-and-forget, like the description pass: generation never waits on this. */
export function scheduleFigureCheck(lookId: string, sourcePhoto: string | null | undefined) {
  if (!sourcePhoto || !figureCheckEnabled()) return
  void checkFigure(lookId, sourcePhoto)
}
