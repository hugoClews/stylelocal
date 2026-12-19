import { ProviderRefusedError } from './openrouter'
import { recordError } from './log'
import { loadSettings } from './settings'

/**
 * fal.ai image editing.
 *
 * fal hosts image models only, so planning and vision stay on OpenRouter; this module
 * exists purely as a cheaper route for the edits themselves. FLUX 2 Flash Edit bills
 * $0.005 per megapixel of input *and* output — about $0.010 for a 1 MP edit, roughly a
 * quarter of the flash-tier price on OpenRouter.
 */
/**
 * Overridable so the client can be pointed at a fal-compatible proxy or a test double.
 * Read at call time: a bundler inlines `process.env.FOO` member access at build time.
 */
function baseUrl(): string {
  const env = process.env as Record<string, string | undefined>
  return (env.FAL_BASE_URL || 'https://fal.run').replace(/\/+$/, '')
}

type FalResponse = {
  images?: { url?: string }[]
  detail?: unknown
  error?: unknown
}

/** fal reports validation problems as a `detail` array; flatten it into one line. */
function describe(detail: unknown): string {
  if (typeof detail === 'string') return detail
  if (Array.isArray(detail)) {
    return detail
      .map((entry) => {
        const row = entry as { msg?: unknown; loc?: unknown }
        const where = Array.isArray(row.loc) ? row.loc.join('.') : ''
        return [where, typeof row.msg === 'string' ? row.msg : JSON.stringify(entry)].filter(Boolean).join(': ')
      })
      .join('; ')
  }
  return detail === undefined ? '' : JSON.stringify(detail)
}

/**
 * Turn a fal failure into something true.
 *
 * fal answers 403 for several unrelated states — a bad key, a locked account, an exhausted
 * balance — and distinguishes them only in `detail`. Mapping the status alone sends people to
 * check a key that is fine, so fal's own words win whenever it gives any. Account states are
 * raised as ProviderRefusedError: retrying cannot fix them, and the UI hides a futile Retry.
 */
function falError(status: number, body: string | undefined): Error {
  let detail: unknown
  try {
    const parsed = body ? (JSON.parse(body) as FalResponse) : undefined
    detail = parsed?.detail ?? parsed?.error
  } catch {
    detail = body
  }
  const message = describe(detail).trim().slice(0, 300)

  if (status === 401 || status === 402 || status === 403) {
    // Account-level: no amount of retrying helps, so say what fal said.
    if (message) throw new ProviderRefusedError(`fal: ${message}`)
    throw new ProviderRefusedError(
      status === 402
        ? 'fal reports insufficient balance for this request.'
        : 'fal rejected the request. Check the key and account at fal.ai.',
    )
  }
  if (status === 429) {
    return new Error('fal is rate-limiting requests. Wait a moment and retry.')
  }
  if (status === 422) {
    return new Error(`fal rejected the request: ${message || 'invalid input.'}`)
  }
  return new Error(`fal returned HTTP ${status}.${message ? ' ' + message : ''}`)
}

/**
 * One clothing-only edit through fal. The source photo is passed inline as a data URI and
 * `sync_mode` returns the result the same way, so the image never lands in fal's request
 * history as a hosted file.
 */
export async function requestFalImageEdit(photo: string, prompt: string): Promise<Buffer> {
  const { falKey, falModel } = loadSettings()
  if (!falKey) throw new Error('Add your fal API key in Profile before generating images.')

  let response: Response
  try {
    response = await fetch(`${baseUrl()}/${falModel}`, {
      method: 'POST',
      headers: {
        Authorization: 'Key ' + falKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt,
        image_urls: [photo],
        num_images: 1,
        output_format: 'png',
        // Return the image inline instead of leaving a copy in fal's request history.
        sync_mode: true,
      }),
      signal: AbortSignal.timeout(300_000),
    })
  } catch (error) {
    const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'could not be reached'
    throw new Error(`fal ${reason}.`)
  }

  if (!response.ok) {
    const body = await response.text().catch(() => undefined)
    recordError(
      'fal image edit',
      `HTTP ${response.status} from ${falModel}`,
      (body ?? '').slice(0, 600),
    )
    throw falError(response.status, body)
  }

  const parsed = (await response.json()) as FalResponse
  const url = parsed.images?.[0]?.url
  if (typeof url !== 'string' || !url) {
    throw new Error('fal did not return an edited image.')
  }

  // sync_mode gives a data URI; a hosted URL is still possible, so handle both.
  const inline = /^data:image\/[a-z+]+;base64,(.+)$/i.exec(url)
  let data: Buffer
  if (inline) {
    data = Buffer.from(inline[1], 'base64')
  } else {
    const file = await fetch(url, { signal: AbortSignal.timeout(120_000) })
    if (!file.ok) throw new Error(`fal image could not be downloaded (HTTP ${file.status}).`)
    data = Buffer.from(await file.arrayBuffer())
  }
  if (!data.length) throw new Error('fal returned an empty image.')
  return data
}

/** Profile "Test connection" for fal: a 1-pixel edit is the cheapest real proof the key works. */
export async function checkFalKey(key: string): Promise<{ model: string }> {
  const { falModel } = loadSettings()
  let response: Response
  try {
    // A HEAD-like probe is not offered, so ask the queue endpoint about a nonexistent request:
    // it authenticates without running a model, so the check costs nothing.
    response = await fetch(`${baseUrl().replace('fal.run', 'queue.fal.run')}/${falModel}/requests/not-a-real-request`, {
      headers: { Authorization: 'Key ' + key },
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new Error('Could not reach fal from this server.')
  }
  if (response.status === 401 || response.status === 403) {
    throw new Error('fal rejected the API key.')
  }
  if (response.status >= 500) {
    throw new Error(`fal returned HTTP ${response.status}.`)
  }
  // 404/422 both mean the key authenticated and fal simply has no such request.
  return { model: falModel }
}
