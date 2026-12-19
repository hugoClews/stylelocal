'use client'

import type { Phase } from '@/lib/client/types'
import { SECONDARY_BUTTON } from './ui'

export type Notice = { text: string; error: boolean } | null

/**
 * Progress and messages live directly under the header, where they are always visible —
 * generation runs for minutes, so status must not sit at the bottom of a scrolled page.
 */
export function StatusBar({
  phase,
  done,
  total,
  notice,
  onRetry,
  canRetry,
}: {
  phase: Phase
  done: number
  total: number
  notice: Notice
  onRetry: () => void
  canRetry: boolean
}) {
  const working = phase === 'analyzing' || phase === 'generating'
  const message =
    notice?.text ||
    (phase === 'analyzing'
      ? 'Reading your photo’s colours, then designing the outfits…'
      : phase === 'generating'
        ? `Generating looks — ${done} of ${total} ready. You can leave this tab open.`
        : '')
  if (!working && !message && !canRetry) return null

  const percent = total > 0 ? Math.round((done / total) * 100) : 0
  const isError = Boolean(notice?.error) || phase === 'error'

  return (
    <div
      role="status"
      aria-live="polite"
      className={'border-t border-line px-4 py-2.5 sm:px-7 ' + (isError ? 'bg-danger/8' : 'bg-surface')}
    >
      <div className="mx-auto flex max-w-[1540px] flex-wrap items-center gap-x-4 gap-y-2">
        {working ? (
          <span className="relative inline-flex h-2 w-2 shrink-0" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ink opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-ink" />
          </span>
        ) : null}
        <span className={'min-w-0 flex-1 text-xs leading-relaxed ' + (isError ? 'text-danger' : 'text-muted')}>
          {message}
        </span>
        {canRetry ? (
          <button type="button" className={SECONDARY_BUTTON} onClick={onRetry}>
            Retry remaining
          </button>
        ) : null}
      </div>
      {phase === 'generating' && total > 0 ? (
        <div className="mx-auto mt-2 h-0.5 w-full max-w-[1540px] overflow-hidden bg-line">
          <div className="h-full bg-ink transition-[width] duration-500" style={{ width: `${percent}%` }} />
        </div>
      ) : null}
    </div>
  )
}
