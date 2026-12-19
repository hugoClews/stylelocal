'use client'

import { useEffect, useRef, useState } from 'react'
import { SHEET, SHEET_FOOT, SHEET_LABEL, SHEET_QUIET } from './ui'
import { useDialogCancel } from './useDialogCancel'

export type ConfirmRequest = {
  /** Small-caps line above the title. */
  label: string
  title: string
  /** The consequence, stated plainly. */
  body: string
  /** Anything that survives the action, so the stakes are honest. */
  note?: string
  /** Optional image for context — the look being acted on. */
  image?: string
  confirmLabel: string
  cancelLabel?: string
  /** Footer aside, e.g. what is left untouched. */
  footnote?: string
  tone?: 'danger' | 'default'
  run: () => Promise<void>
}

/**
 * One confirmation sheet for every irreversible action, replacing the browser's
 * `confirm()`. It shows what is being acted on, what the action costs, and reports a
 * server refusal in place instead of closing and dropping it into the status bar.
 */
export function ConfirmDialog({ request, onClose }: { request: ConfirmRequest | null; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (request && !dialog.open) dialog.showModal()
    if (!request && dialog.open) dialog.close()
  }, [request])

  useEffect(() => {
    if (!request) return
    setBusy(false)
    setError(null)
  }, [request])

  const confirm = async () => {
    if (!request || busy) return
    setBusy(true)
    setError(null)
    try {
      await request.run()
      onClose()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'That action could not be completed.')
      setBusy(false)
    }
  }

  const danger = request?.tone !== 'default'

  // Escape must not dismiss the sheet mid-request, and must keep React's state in step.
  useDialogCancel(dialogRef, request !== null, onClose, () => busy)

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="confirmTitle"
      onClick={(event) => {
        if (event.target === dialogRef.current && !busy) onClose()
      }}
      className={SHEET.replace('w-[min(560px,94vw)]', 'w-[min(430px,94vw)]')}
    >
      {request ? (
        <>
          <div className="flex gap-4 px-6 pt-6">
            {request.image ? (
              <img
                src={request.image}
                alt=""
                className="h-[116px] w-[78px] shrink-0 rounded-field bg-image object-cover object-[center_14%]"
              />
            ) : null}
            <div className="min-w-0">
              <span className={SHEET_LABEL}>{request.label}</span>
              <h2 id="confirmTitle" className="mt-2 text-[19px] leading-tight font-medium tracking-[-0.03em] text-ink">
                {request.title}
              </h2>
            </div>
          </div>

          <div className="px-6 pt-5 pb-6">
            <p className="text-[13px] leading-relaxed text-ink">{request.body}</p>
            {request.note ? <p className="mt-2 text-[11px] leading-relaxed text-muted">{request.note}</p> : null}
            {error ? (
              <p role="alert" className="mt-4 rounded-field border border-danger px-4 py-3 text-[12px] text-danger">
                {error}
              </p>
            ) : null}
          </div>

          <div className={SHEET_FOOT}>
            <button
              type="button"
              className={
                'w-full rounded-field px-4 py-4 text-center text-sm font-semibold transition hover:opacity-90 ' +
                'disabled:cursor-not-allowed disabled:opacity-40 ' +
                (danger ? 'bg-danger text-white' : 'bg-action text-action-ink')
              }
              disabled={busy}
              onClick={confirm}
            >
              {busy ? 'Working…' : request.confirmLabel}
            </button>
            <div className="mt-3 flex items-center justify-between">
              <button type="button" className={SHEET_QUIET} disabled={busy} onClick={onClose}>
                {request.cancelLabel ?? 'Cancel'}
              </button>
              {request.footnote ? <span className="text-[11px] text-muted">{request.footnote}</span> : null}
            </div>
          </div>
        </>
      ) : null}
    </dialog>
  )
}
