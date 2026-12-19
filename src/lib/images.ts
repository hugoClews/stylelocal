import { requestFalImageEdit } from './fal'
import { recordRequest } from './log'
import { requestImageEdit } from './openrouter'
import { activeImageModel, loadSettings, perImageCost } from './settings'

/** What an image call was for, so the request log is readable months later. */
export type ImageContext = {
  kind: 'look' | 'cut-out'
  subject: string
  /** Cut-outs only: whether the garment was masked out locally before being sent. */
  isolated?: boolean
}

/**
 * One entry point for every image edit, so callers never care which provider is configured
 * and every call lands in the request log with the same shape. Planning and vision always go
 * through OpenRouter; only the edits route.
 */
export async function generateImageEdit(
  photo: string,
  prompt: string,
  context: ImageContext = { kind: 'look', subject: '' },
): Promise<Buffer> {
  const settings = loadSettings()
  const provider = settings.imageProvider
  const model = activeImageModel(settings)
  const started = Date.now()
  try {
    const data = provider === 'fal' ? await requestFalImageEdit(photo, prompt) : await requestImageEdit(photo, prompt)
    recordRequest({
      at: started,
      kind: context.kind,
      provider,
      model,
      subject: context.subject,
      ms: Date.now() - started,
      ok: true,
      bytes: data.length,
      costUsd: perImageCost(model) ?? undefined,
      isolated: context.isolated,
    })
    return data
  } catch (error) {
    recordRequest({
      at: started,
      kind: context.kind,
      provider,
      model,
      subject: context.subject,
      ms: Date.now() - started,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      isolated: context.isolated,
    })
    throw error
  }
}
