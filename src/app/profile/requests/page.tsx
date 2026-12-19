'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { del, get } from '@/lib/client/api'
import { Header } from '@/components/Header'
import { QUIET_BUTTON, SECONDARY_BUTTON, SECTION_LABEL } from '@/components/ui'

type RequestEntry = {
  at: number
  kind: string
  provider: string
  model: string
  subject: string
  ms: number
  ok: boolean
  error?: string
  bytes?: number
  costUsd?: number
  isolated?: boolean
}

const FILTERS = [
  { value: 'all', label: 'Everything' },
  { value: 'images', label: 'Images only' },
  { value: 'failed', label: 'Failures only' },
] as const

const IMAGE_KINDS = new Set(['look', 'cut-out'])

function when(at: number): string {
  return new Date(at).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

/**
 * Every provider call this server has made, so a failure can be traced to the request that
 * caused it rather than inferred from a banner. Images and the text calls that plan them are
 * both here: a batch most often fails during planning, before any image is requested.
 */
export default function RequestLogPage() {
  const [rows, setRows] = useState<RequestEntry[] | null>(null)
  const [filter, setFilter] = useState<(typeof FILTERS)[number]['value']>('all')
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const result = await get<{ requests: RequestEntry[] }>('/api/logs/requests?limit=500', 'Could not read the log.')
      setRows(result.requests)
      setNote(null)
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not read the log.')
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const shown = useMemo(() => {
    if (!rows) return []
    if (filter === 'images') return rows.filter((row) => IMAGE_KINDS.has(row.kind))
    if (filter === 'failed') return rows.filter((row) => !row.ok)
    return rows
  }, [rows, filter])

  const totals = useMemo(() => {
    const images = (rows ?? []).filter((row) => IMAGE_KINDS.has(row.kind))
    return {
      calls: rows?.length ?? 0,
      failed: (rows ?? []).filter((row) => !row.ok).length,
      images: images.length,
      spend: images.filter((row) => row.ok).reduce((sum, row) => sum + (row.costUsd ?? 0), 0),
    }
  }, [rows])

  return (
    <>
      <Header />
      <main className="mx-auto max-w-[1100px] px-4 py-8 sm:px-7">
        <Link href="/profile" className="text-xs text-muted no-underline transition hover:text-ink">
          ← Profile
        </Link>
        <h1 className="mt-3 text-[26px] leading-tight font-medium tracking-[-0.03em]">Request log</h1>
        <p className="mt-2 max-w-[70ch] text-sm leading-relaxed text-muted">
          Every call this server has made to a provider, newest first — image edits and the planning and
          description calls around them. API keys are stripped before anything is written down.
        </p>

        <div className="panel mt-6 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className={SECTION_LABEL}>
              {totals.calls} calls · {totals.images} images · {totals.failed} failed ·{' '}
              {totals.spend ? `≈ $${totals.spend.toFixed(2)} spent` : 'no known cost'}
            </span>
            <div className="flex items-center gap-2">
              <button type="button" className={QUIET_BUTTON} onClick={() => void load()}>
                Refresh
              </button>
              {rows?.length ? (
                <button
                  type="button"
                  className={QUIET_BUTTON}
                  onClick={async () => {
                    try {
                      await del('/api/logs/requests', 'Could not clear the log.')
                      setRows([])
                    } catch (error) {
                      setNote(error instanceof Error ? error.message : 'Could not clear the log.')
                    }
                  }}
                >
                  Clear
                </button>
              ) : null}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            {FILTERS.map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setFilter(option.value)}
                className={
                  'cursor-pointer rounded-pill border px-3.5 py-1.5 text-xs font-semibold transition ' +
                  (filter === option.value
                    ? 'border-action bg-action text-action-ink'
                    : 'border-line text-muted hover:border-ink')
                }
              >
                {option.label}
              </button>
            ))}
          </div>

          {note ? <p className="mt-4 text-xs text-danger">{note}</p> : null}

          {rows === null ? (
            <p className="mt-5 text-xs text-muted">Reading…</p>
          ) : shown.length === 0 ? (
            <p className="mt-5 text-xs text-muted">
              {rows.length ? 'Nothing matches this filter.' : 'No provider calls recorded yet.'}
            </p>
          ) : (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-line text-[10px] tracking-[0.1em] text-muted uppercase">
                    <th className="py-2 pr-3 font-semibold">When</th>
                    <th className="py-2 pr-3 font-semibold">Kind</th>
                    <th className="py-2 pr-3 font-semibold">Subject</th>
                    <th className="py-2 pr-3 font-semibold">Model</th>
                    <th className="py-2 pr-3 text-right font-semibold">Time</th>
                    <th className="py-2 pr-3 text-right font-semibold">Cost</th>
                    <th className="py-2 font-semibold">Result</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((row, index) => (
                    <tr key={row.at + row.kind + index} className="border-b border-line align-top">
                      <td className="py-2 pr-3 whitespace-nowrap text-muted">{when(row.at)}</td>
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {row.kind}
                        {row.isolated === true ? (
                          <span className="ml-1 text-[10px] text-muted">· isolated</span>
                        ) : row.isolated === false ? (
                          <span className="ml-1 text-[10px] text-muted">· whole photo</span>
                        ) : null}
                      </td>
                      <td className="max-w-[260px] py-2 pr-3 text-muted">{row.subject || '—'}</td>
                      <td className="py-2 pr-3 whitespace-nowrap text-muted">
                        {row.provider} · {row.model}
                      </td>
                      <td className="py-2 pr-3 text-right whitespace-nowrap text-muted">
                        {(row.ms / 1000).toFixed(1)}s
                      </td>
                      <td className="py-2 pr-3 text-right whitespace-nowrap text-muted">
                        {row.ok && row.costUsd ? `$${row.costUsd.toFixed(3)}` : '—'}
                      </td>
                      <td className="py-2">
                        {row.ok ? (
                          <span className="text-muted">ok</span>
                        ) : (
                          <span className="text-danger">{row.error || 'failed'}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <a
            href="/api/logs/requests?limit=1000"
            target="_blank"
            rel="noopener noreferrer"
            className={SECONDARY_BUTTON + ' mt-5'}
          >
            Open raw log
          </a>
        </div>
      </main>
    </>
  )
}
