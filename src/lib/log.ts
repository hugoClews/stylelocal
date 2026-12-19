import { appendFileSync, chmodSync, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { ERROR_LOG, REQUEST_LOG } from './paths'

/**
 * Error recording the owner can actually read.
 *
 * Everything that fails in a background job used to go to stdout only, which meant the UI said
 * "something failed" and the real reason — usually the provider's own words — was visible only
 * to whoever ran the server in a terminal. Entries are kept both in memory (for an immediate
 * read with no file I/O) and appended to a private file so they survive a restart.
 */
export type LogEntry = {
  at: number
  scope: string
  message: string
  detail?: string
}

const MAX_IN_MEMORY = 200
const MAX_FILE_BYTES = 512 * 1024

const globalForLog = globalThis as unknown as { stylelocalLog?: LogEntry[] }
function buffer(): LogEntry[] {
  globalForLog.stylelocalLog ??= []
  return globalForLog.stylelocalLog
}

/**
 * Strip anything that looks like a credential before it reaches disk or the browser. Error
 * bodies echo request details more often than you would like, and this file is read by a page.
 */
export function redact(text: string): string {
  return text
    .replace(/\bsk-or-[A-Za-z0-9._~-]{8,}/g, 'sk-or-…')
    .replace(/\bfal_sk_[A-Za-z0-9._~+/=-]{6,}/g, 'fal_sk_…')
    .replace(/\b(Bearer|Key)\s+[A-Za-z0-9._~+/=:-]{8,}/gi, '$1 …')
    .replace(/"(api_?key|authorization|token|secret)"\s*:\s*"[^"]*"/gi, '"$1":"…"')
}

export function messageOf(error: unknown): string {
  if (error instanceof Error) {
    // Validation failures wrap the specific reason as a cause. Without this the log only ever
    // showed the generic sentence shown to the owner, which says nothing about what to fix.
    const cause = error.cause
    const detail =
      cause instanceof Error ? cause.message : typeof cause === 'string' ? cause : ''
    return detail && !error.message.includes(detail) ? `${error.message} (${detail})` : error.message
  }
  if (typeof error === 'string') return error
  try {
    return JSON.stringify(error)
  } catch {
    return String(error)
  }
}

/**
 * Record a failure. Always also writes to stdout so `server.log` keeps its running narrative;
 * this adds a structured, readable-in-the-app copy rather than replacing it.
 */
export function recordError(scope: string, error: unknown, detail?: string): LogEntry {
  const entry: LogEntry = {
    at: Date.now(),
    scope,
    message: redact(messageOf(error)).slice(0, 600),
    detail: detail ? redact(detail).slice(0, 1200) : undefined,
  }

  const rows = buffer()
  rows.push(entry)
  if (rows.length > MAX_IN_MEMORY) rows.splice(0, rows.length - MAX_IN_MEMORY)

  console.log(`${scope}: ${entry.message}${entry.detail ? ' | ' + entry.detail : ''}`)

  try {
    // Keep the file from growing without bound: once it is large, start it again.
    if (existsSync(ERROR_LOG)) {
      if (statSync(ERROR_LOG).size > MAX_FILE_BYTES) writeFileSync(ERROR_LOG, '', { mode: 0o600 })
    }
    appendFileSync(ERROR_LOG, JSON.stringify(entry) + '\n', { mode: 0o600 })
    chmodSync(ERROR_LOG, 0o600)
  } catch {
    // Logging must never be the reason a request fails.
  }
  return entry
}

/** Most recent first, newest `limit` entries, memory first and the file behind it. */
export function recentErrors(limit = 50): LogEntry[] {
  const rows = [...buffer()]
  if (rows.length < limit && existsSync(ERROR_LOG)) {
    try {
      const fromFile = readFileSync(ERROR_LOG, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => {
          try {
            return JSON.parse(line) as LogEntry
          } catch {
            return null
          }
        })
        .filter((row): row is LogEntry => Boolean(row && typeof row.at === 'number'))
      const seen = new Set(rows.map((row) => row.at + row.scope + row.message))
      for (const row of fromFile) {
        if (!seen.has(row.at + row.scope + row.message)) rows.push(row)
      }
    } catch {
      // A damaged log should not stop the readable part being shown.
    }
  }
  return rows.sort((a, b) => b.at - a.at).slice(0, limit)
}

export function clearErrors() {
  buffer().length = 0
  try {
    writeFileSync(ERROR_LOG, '', { mode: 0o600 })
  } catch {
    // Nothing to do; the in-memory copy is cleared either way.
  }
}

/** One provider call: what was asked for, of whom, and how it went. */
export type RequestEntry = {
  at: number
  /** 'look' | 'cut-out' | 'planning' | 'palette' | 'description' | 'colour scan' */
  kind: string
  provider: string
  model: string
  /** The look title or garment label the call was for. */
  subject: string
  ms: number
  ok: boolean
  /** Set when the call failed. */
  error?: string
  /** Bytes of image returned, when the call produced one. */
  bytes?: number
  /** Rough cost in USD, when the model's price is known. */
  costUsd?: number
  /** Whether a cut-out was pre-isolated locally before being sent. */
  isolated?: boolean
}

const MAX_REQUESTS_IN_MEMORY = 500
const MAX_REQUEST_FILE_BYTES = 2 * 1024 * 1024

const globalForRequests = globalThis as unknown as { stylelocalRequests?: RequestEntry[] }
function requestBuffer(): RequestEntry[] {
  globalForRequests.stylelocalRequests ??= []
  return globalForRequests.stylelocalRequests
}

/** Record one provider call. Never throws: logging must not break a request. */
export function recordRequest(entry: RequestEntry) {
  const safe: RequestEntry = {
    ...entry,
    subject: redact(entry.subject).slice(0, 200),
    error: entry.error ? redact(entry.error).slice(0, 300) : undefined,
  }
  const rows = requestBuffer()
  rows.push(safe)
  if (rows.length > MAX_REQUESTS_IN_MEMORY) rows.splice(0, rows.length - MAX_REQUESTS_IN_MEMORY)
  try {
    if (existsSync(REQUEST_LOG) && statSync(REQUEST_LOG).size > MAX_REQUEST_FILE_BYTES) {
      writeFileSync(REQUEST_LOG, '', { mode: 0o600 })
    }
    appendFileSync(REQUEST_LOG, JSON.stringify(safe) + '\n', { mode: 0o600 })
    chmodSync(REQUEST_LOG, 0o600)
  } catch {
    // The in-memory copy is still available to the page.
  }
}

/** Newest first. Reads the file behind the in-memory ring so history survives a restart. */
export function recentRequests(limit = 200): RequestEntry[] {
  const rows = [...requestBuffer()]
  if (rows.length < limit && existsSync(REQUEST_LOG)) {
    try {
      const seen = new Set(rows.map((row) => row.at + row.kind + row.subject))
      for (const line of readFileSync(REQUEST_LOG, 'utf8').split('\n')) {
        if (!line) continue
        try {
          const row = JSON.parse(line) as RequestEntry
          if (typeof row.at === 'number' && !seen.has(row.at + row.kind + row.subject)) rows.push(row)
        } catch {
          // Skip a truncated line rather than losing the rest of the log.
        }
      }
    } catch {
      // Show whatever is in memory.
    }
  }
  return rows.sort((a, b) => b.at - a.at).slice(0, limit)
}

export function clearRequests() {
  requestBuffer().length = 0
  try {
    writeFileSync(REQUEST_LOG, '', { mode: 0o600 })
  } catch {
    // Nothing further to do.
  }
}
