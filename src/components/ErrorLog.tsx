'use client'

import { useCallback, useEffect, useState } from 'react'
import { del, get } from '@/lib/client/api'
import { QUIET_BUTTON, SECONDARY_BUTTON, SECTION_LABEL } from './ui'

type LogEntry = {
  at: number
  scope: string
  message: string
  detail?: string
}

function when(at: number): string {
  const seconds = Math.round((Date.now() - at) / 1000)
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.round(seconds / 60)} min ago`
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h ago`
  return new Date(at).toLocaleString()
}

/**
 * What actually went wrong, in the app. Background work fails inside jobs, where the only
 * previous record was the server's stdout — so the UI could say "something failed" while the
 * provider's own explanation stayed invisible to whoever was using the app.
 */
export function ErrorLog() {
  const [entries, setEntries] = useState<LogEntry[] | null>(null)
  const [open, setOpen] = useState<number | null>(null)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const result = await get<{ errors: LogEntry[] }>('/api/logs', 'Could not read the error log.')
      setEntries(result.errors)
      setNote(null)
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not read the error log.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const clear = async () => {
    try {
      await del('/api/logs', 'Could not clear the error log.')
      setEntries([])
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not clear the error log.')
    }
  }

  return (
    <section className="panel mt-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className={SECTION_LABEL}>Recent errors</span>
        <div className="flex items-center gap-2">
          <button type="button" className={QUIET_BUTTON} onClick={() => void load()}>
            Refresh
          </button>
          {entries?.length ? (
            <button type="button" className={QUIET_BUTTON} onClick={() => void clear()}>
              Clear
            </button>
          ) : null}
        </div>
      </div>

      <p className="mt-1 text-[11px] leading-relaxed text-muted">
        Whatever failed most recently, including the provider&rsquo;s own words. API keys are stripped before
        anything is written down. Every provider call, successful or not, is listed in the{' '}
        <a href="/profile/requests" className="underline underline-offset-2">
          request log
        </a>
        .
      </p>

      {note ? <p className="mt-3 text-xs text-danger">{note}</p> : null}

      {entries === null ? (
        <p className="mt-4 text-xs text-muted">Reading…</p>
      ) : entries.length === 0 ? (
        <p className="mt-4 text-xs text-muted">Nothing has failed since the log was last cleared.</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-1.5">
          {entries.map((entry, index) => (
            <li key={entry.at + entry.scope + index} className="rounded-field bg-image p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <strong className="text-xs font-semibold">{entry.scope}</strong>
                <span className="text-[10px] text-muted">{when(entry.at)}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink">{entry.message}</p>
              {entry.detail ? (
                open === index ? (
                  <pre className="mt-2 overflow-x-auto rounded-field bg-surface p-2 text-[10px] leading-relaxed text-muted">
                    {entry.detail}
                  </pre>
                ) : (
                  <button
                    type="button"
                    className="mt-1 text-[10px] text-muted underline underline-offset-2 transition hover:text-ink"
                    onClick={() => setOpen(index)}
                  >
                    Show detail
                  </button>
                )
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {entries?.length ? (
        <a href="/api/logs?limit=200" target="_blank" rel="noopener noreferrer" className={SECONDARY_BUTTON + ' mt-4'}>
          Open raw log
        </a>
      ) : null}
    </section>
  )
}
