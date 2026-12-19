import { NextResponse } from 'next/server'
import { InputError } from './photo'
import { recordError } from './log'

/**
 * The server binds to loopback, and these checks keep a stray proxy or a
 * cross-origin page from driving the studio: same-host requests only, and
 * state-changing calls must be same-origin JSON.
 */
export class ForbiddenError extends Error {}
export class NotFoundError extends Error {}
export class ConflictError extends Error {}
export class BusyError extends Error {}

const LOOPBACK_HOST = /^(?:127\.0\.0\.1|\[::1\]|localhost)(?::\d{1,5})?$/

export function assertLocal(request: Request, post = false) {
  const host = request.headers.get('host') ?? ''
  if (!LOOPBACK_HOST.test(host)) {
    throw new ForbiddenError(post ? 'Only same-origin JSON requests are allowed.' : 'Local host only.')
  }
  if (!post) return
  const origin = request.headers.get('origin')
  if (origin && origin !== `http://${host}` && origin !== `https://${host}`) {
    throw new ForbiddenError('Only same-origin JSON requests are allowed.')
  }
  const contentType = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    throw new ForbiddenError('Only same-origin JSON requests are allowed.')
  }
}

export function json(payload: unknown, status = 200) {
  return NextResponse.json(payload, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Read a JSON object body under an explicit byte limit, as the Python server did. */
export async function readJsonBody(request: Request, limit: number): Promise<Record<string, unknown>> {
  const declared = Number(request.headers.get('content-length') ?? '0')
  if (declared > limit) {
    throw new PayloadError('Request exceeds this action’s size limit.')
  }
  const text = await request.text()
  if (!text.length || Buffer.byteLength(text) > limit) {
    throw new PayloadError('Request exceeds this action’s size limit.')
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    throw new InputError('Expected an object.')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new InputError('Expected an object.')
  }
  return parsed as Record<string, unknown>
}

export class PayloadError extends Error {}

/** Map every known failure to the status and wording the UI already handles. */
export function errorResponse(error: unknown) {
  if (error instanceof ForbiddenError) return json({ error: error.message }, 403)
  if (error instanceof NotFoundError) return json({ error: error.message }, 404)
  if (error instanceof ConflictError) return json({ error: error.message }, 409)
  if (error instanceof BusyError) return json({ error: error.message }, 429)
  if (error instanceof PayloadError) return json({ error: error.message }, 413)
  if (error instanceof InputError || error instanceof RangeError || error instanceof TypeError) {
    return json({ error: error.message }, 400)
  }
  recordError('Request', error)
  return json({ error: 'Studio request failed. Check the server log.' }, 500)
}

/** Provider failures are the caller's to see verbatim, with a 502 like the original. */
export function providerResponse(error: unknown) {
  return json({ error: error instanceof Error ? error.message : 'Provider request failed.' }, 502)
}
