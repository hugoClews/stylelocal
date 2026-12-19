import { loadSettings, requireKey } from './settings'
import { recordError, recordRequest } from './log'

/**
 * Read configuration at call time. A bundler inlines `process.env.FOO` member
 * access at build time, which would freeze these to whatever the build saw.
 */
function env(name: string): string | undefined {
  return (process.env as Record<string, string | undefined>)[name]
}

/** Overridable so the studio can use an OpenRouter-compatible proxy or a test double. */
function baseUrl(): string {
  return (env('OPENROUTER_BASE_URL') || 'https://openrouter.ai/api/v1').replace(/\/+$/, '')
}

type ImagePart = { type: 'image_url'; image_url: { url: string } }
type TextPart = { type: 'text'; text: string }

type ChatResponse = {
  choices?: {
    message?: {
      content?: string | (TextPart | ImagePart)[] | null
      images?: { image_url?: { url?: string } }[]
    }
  }[]
  error?: { message?: string }
}

function headers(key: string): Record<string, string> {
  return {
    Authorization: 'Bearer ' + key,
    'Content-Type': 'application/json',
    'HTTP-Referer': env('OPENROUTER_SITE_URL') || 'http://127.0.0.1:8765',
    'X-Title': env('OPENROUTER_SITE_NAME') || 'StyleLocal',
  }
}

/**
 * What went wrong at the provider, and therefore whether to try again.
 * - refused: a policy or account refusal (e.g. Google's "flagged for suspicious activity"). Never retry.
 * - rate_limited / unavailable: temporary. Retry with backoff.
 * - key / credit / other: retrying will not help.
 */
export type ProviderFailureKind = 'key' | 'credit' | 'refused' | 'rate_limited' | 'unavailable' | 'other'

export type ProviderFailure = {
  kind: ProviderFailureKind
  /** HTTP status OpenRouter returned. */
  status: number
  /** Status the upstream provider (e.g. Google) returned, when OpenRouter wrapped it. */
  upstreamStatus?: number
  /** The most specific provider message available, untruncated (capped for safety). */
  message: string
  /** Milliseconds the provider asked us to wait, from Retry-After. */
  retryAfterMs?: number
}

const REFUSAL_TEXT = /terms of use|flagged|suspicious activity|moderation|content policy|safety|PERMISSION_DENIED|prohibited/i

function readJson(text: string | undefined): Record<string, unknown> | undefined {
  if (!text) return undefined
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
  } catch {
    return undefined
  }
}

/**
 * Classify a failed response. OpenRouter often reports an upstream refusal as a 502 whose
 * `error.metadata.raw` holds the real provider error (e.g. a Google 403), so look inside it.
 */
export function classifyProviderFailure(
  status: number,
  body: string | undefined,
  retryAfter?: string | null,
): ProviderFailure {
  const error = readJson(body)?.error as
    | { message?: unknown; metadata?: { raw?: unknown; reasons?: unknown } }
    | undefined
  const rawText = typeof error?.metadata?.raw === 'string' ? error.metadata.raw : undefined
  const upstream = readJson(rawText)?.error as { code?: unknown; status?: unknown; message?: unknown } | undefined
  const upstreamStatus = typeof upstream?.code === 'number' ? upstream.code : undefined
  const upstreamState = typeof upstream?.status === 'string' ? upstream.status : ''
  const message = String(
    (typeof upstream?.message === 'string' && upstream.message) ||
      rawText ||
      (typeof error?.message === 'string' && error.message) ||
      body ||
      `HTTP ${status}`,
  ).slice(0, 2000)
  const seconds = retryAfter ? Number(retryAfter) : NaN
  const retryAfterMs = Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined
  const base = { status, upstreamStatus, message, retryAfterMs }
  const refusalText = REFUSAL_TEXT.test(message) || REFUSAL_TEXT.test(upstreamState) || Array.isArray(error?.metadata?.reasons)

  if (status === 401) return { ...base, kind: 'key' }
  if (status === 402) return { ...base, kind: 'credit' }
  if (upstreamStatus === 403 || upstreamState === 'PERMISSION_DENIED') return { ...base, kind: 'refused' }
  if (status === 403) return { ...base, kind: refusalText ? 'refused' : 'key' }
  if (status === 429 || upstreamStatus === 429 || upstreamState === 'RESOURCE_EXHAUSTED') {
    return { ...base, kind: 'rate_limited' }
  }
  if (refusalText && (status === 400 || status === 502)) return { ...base, kind: 'refused' }
  if (status === 408 || status >= 500) return { ...base, kind: 'unavailable' }
  return { ...base, kind: 'other' }
}

/** A refusal from the provider. Callers should stop, not retry. */
export class ProviderRefusedError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProviderRefusedError'
  }
}

/**
 * After a refusal, pause calls to that model so a batch does not keep hitting a blocked account.
 * Keyed by model: switching models in Profile is not blocked by an earlier model's refusal.
 */
const REFUSAL_PAUSE_MS = 15 * 60_000
const refusals = new Map<string, { until: number; reason: string }>()

/** For tests and for the owner after the account issue is resolved (a server restart also clears it). */
export function clearProviderPause(): void {
  refusals.clear()
}

function refusalMessage(what: string, reason: string): string {
  return (
    `${what} provider refused the request: ${reason.slice(0, 300)} ` +
    'Calls to this model are paused for 15 minutes; retrying will not help until the cause is resolved. See the server log.'
  )
}

/** Turn provider failures into messages that say what the owner can actually do. */
function providerError(failure: ProviderFailure, what: string): Error {
  switch (failure.kind) {
    case 'key':
      return new Error('OpenRouter rejected the API key. Check it in Profile.')
    case 'credit':
      return new Error('OpenRouter reports insufficient credit for this request.')
    case 'refused':
      return new ProviderRefusedError(refusalMessage(what, failure.message))
    case 'rate_limited':
      return new Error(`${what} provider is rate-limiting requests. Wait a few minutes and retry.`)
    default:
      return new Error(`${what} provider returned HTTP ${failure.status}. ${failure.message.slice(0, 200)}`)
  }
}

const MAX_ATTEMPTS = 3

/** Backoff before attempt n+1 (n counted from 1): honour Retry-After, else 2 s, 4 s… plus jitter, capped at 30 s. */
export function retryDelayMs(attempt: number, retryAfterMs?: number): number {
  const fallback = 2000 * 2 ** (attempt - 1) + Math.floor(Math.random() * 500)
  return Math.min(retryAfterMs ?? fallback, 30_000)
}

async function callChat(body: Record<string, unknown>, timeoutMs: number, what: string): Promise<ChatResponse> {
  const key = requireKey()
  const model = String(body.model)
  for (let attempt = 1; ; attempt++) {
    const paused = refusals.get(model)
    if (paused && Date.now() < paused.until) {
      throw new ProviderRefusedError(refusalMessage(what, paused.reason))
    }
    let response: Response
    try {
      response = await fetch(baseUrl() + '/chat/completions', {
        method: 'POST',
        headers: headers(key),
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      })
    } catch (error) {
      const reason = error instanceof Error && error.name === 'TimeoutError' ? 'timed out' : 'could not be reached'
      throw new Error(`${what} provider ${reason}.`)
    }
    if (!response.ok) {
      const text = await response.text().catch(() => undefined)
      const failure = classifyProviderFailure(response.status, text, response.headers.get('retry-after'))
      // Full detail for the owner; the body carries the provider's message, never our key.
      recordError(
        `${what} via OpenRouter`,
        failure.message || `HTTP ${failure.status}`,
        JSON.stringify({
          model,
          kind: failure.kind,
          status: failure.status,
          upstreamStatus: failure.upstreamStatus,
          attempt: `${attempt}/${MAX_ATTEMPTS}`,
          generation: response.headers.get('x-generation-id') ?? undefined,
        }),
      )
      if (failure.kind === 'refused') {
        refusals.set(model, { until: Date.now() + REFUSAL_PAUSE_MS, reason: failure.message })
      }
      const retryable = failure.kind === 'rate_limited' || failure.kind === 'unavailable'
      if (retryable && attempt < MAX_ATTEMPTS) {
        await new Promise((resolve) => setTimeout(resolve, retryDelayMs(attempt, failure.retryAfterMs)))
        continue
      }
      throw providerError(failure, what)
    }
    const parsed = (await response.json()) as ChatResponse
    if (parsed.error?.message) {
      throw new Error(`${what} provider error: ${parsed.error.message.slice(0, 200)}`)
    }
    return parsed
  }
}

function messageText(response: ChatResponse): string {
  const content = response.choices?.[0]?.message?.content
  if (typeof content === 'string') return content
  if (Array.isArray(content)) {
    return content
      .filter((part): part is TextPart => part.type === 'text')
      .map((part) => part.text)
      .join('')
  }
  return ''
}

/** Models often wrap strict JSON in a fence; unwrap before validating it. */
export function unwrapJson(raw: string): string {
  const text = raw.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(text)
  return (fenced ? fenced[1] : text).trim()
}

export type JsonRequest = {
  prompt: string
  system: string
  /** A data URL. Only consented images are ever passed here. */
  image?: string
  /** Several data URLs, in order, for calls that compare images. */
  images?: string[]
  maxChars: number
  timeoutMs: number
  what: string
}

/** One text-or-vision call that must come back as strict JSON. */
export async function requestJson(request: JsonRequest): Promise<string> {
  const { visionModel } = loadSettings()
  const content: (TextPart | ImagePart)[] = [{ type: 'text', text: request.prompt }]
  for (const image of request.images ?? (request.image ? [request.image] : [])) {
    content.push({ type: 'image_url', image_url: { url: image } })
  }
  const imageCount = (request.images ?? (request.image ? [request.image] : [])).length
  const started = Date.now()
  try {
    const result = await runJson(request, visionModel, content)
    recordRequest({
      at: started,
      kind: request.what.toLowerCase(),
      provider: 'openrouter',
      model: visionModel,
      subject: imageCount ? `${imageCount} image${imageCount > 1 ? 's' : ''}` : '',
      ms: Date.now() - started,
      ok: true,
    })
    return result
  } catch (error) {
    recordRequest({
      at: started,
      kind: request.what.toLowerCase(),
      provider: 'openrouter',
      model: visionModel,
      subject: imageCount ? `${imageCount} image${imageCount > 1 ? 's' : ''}` : '',
      ms: Date.now() - started,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
}

async function runJson(
  request: JsonRequest,
  visionModel: string,
  content: (TextPart | ImagePart)[],
): Promise<string> {
  const response = await callChat(
    {
      model: visionModel,
      messages: [
        { role: 'system', content: request.system },
        { role: 'user', content },
      ],
      temperature: 0.4,
      max_tokens: 4096,
    },
    request.timeoutMs,
    request.what,
  )
  const text = messageText(response)
  if (text.length > request.maxChars) {
    throw new Error(`${request.what} response was too long.`)
  }
  if (!text.trim()) {
    throw new Error(`${request.what} provider returned no content.`)
  }
  return unwrapJson(text)
}

/**
 * Clothing-only try-on edit: the consented photo goes in, one edited image comes back.
 * These are instructions to a generative provider, not a preservation guarantee.
 */
export async function requestImageEdit(photo: string, prompt: string): Promise<Buffer> {
  const { imageModel } = loadSettings()
  const response = await callChat(
    {
      model: imageModel,
      modalities: ['image', 'text'],
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: prompt },
            { type: 'image_url', image_url: { url: photo } },
          ],
        },
      ],
    },
    300_000,
    'Image',
  )
  const url = response.choices?.[0]?.message?.images?.[0]?.image_url?.url
  const encoded = typeof url === 'string' ? /^data:image\/[a-z+]+;base64,(.+)$/i.exec(url)?.[1] : undefined
  if (!encoded) {
    throw new Error('Image provider did not return an edited image.')
  }
  const data = Buffer.from(encoded, 'base64')
  if (!data.length) {
    throw new Error('Image provider returned an empty image.')
  }
  return data
}

/** Profile "Test connection": confirm the key works without spending on a generation. */
export async function checkKey(key: string): Promise<{ label: string | null; limitRemaining: number | null }> {
  let response: Response
  try {
    response = await fetch(baseUrl() + '/key', {
      headers: { Authorization: 'Bearer ' + key },
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new Error('Could not reach OpenRouter from this server.')
  }
  if (!response.ok) {
    throw providerError(classifyProviderFailure(response.status, undefined), 'Key check')
  }
  const parsed = (await response.json()) as { data?: { label?: string; limit_remaining?: number | null } }
  return {
    label: parsed.data?.label ?? null,
    limitRemaining: typeof parsed.data?.limit_remaining === 'number' ? parsed.data.limit_remaining : null,
  }
}
