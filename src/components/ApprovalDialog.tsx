'use client'

import { useEffect, useRef, useState } from 'react'
import { PRIMARY_BUTTON, SECONDARY_BUTTON, SECTION_LABEL, SHEET } from './ui'
import { useDialogCancel } from './useDialogCancel'

export type ApprovalRequest = {
  original: string
  proposed: string
  reason: string
}

/**
 * Shown when a brief cannot be generated as written. The app never quietly substitutes a
 * different brief: it proposes one, shows exactly what changed, and generates only what the
 * owner confirms. The proposal stays editable so they can steer the rewrite themselves.
 */
export function ApprovalDialog({
  request,
  busy,
  onApprove,
  onClose,
}: {
  request: ApprovalRequest | null
  busy: boolean
  onApprove: (vibe: string) => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState('')

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (request && !dialog.open) {
      setDraft(request.proposed)
      dialog.showModal()
    }
    if (!request && dialog.open) dialog.close()
  }, [request])

  useDialogCancel(dialogRef, request !== null, onClose, () => busy)

  return (
    <dialog
      ref={dialogRef}
      aria-label="Approve a revised brief"
      className={SHEET}
    >
      {request ? (
        <div className="p-6">
          <h2 className="text-lg font-medium tracking-[-0.02em]">This brief needs a change</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{request.reason}</p>

          <p className={SECTION_LABEL + ' mt-5'}>You asked for</p>
          <p className="mt-1.5 text-sm text-muted line-through decoration-danger/60">{request.original}</p>

          <label className={SECTION_LABEL + ' mt-5 block'} htmlFor="approval-draft">
            Generate this instead
          </label>
          <textarea
            id="approval-draft"
            value={draft}
            maxLength={160}
            rows={3}
            onChange={(event) => setDraft(event.target.value)}
            className="mt-1.5 w-full resize-none rounded-card border border-line bg-page px-3 py-2 text-sm text-ink outline-none focus:border-ink"
          />
          <p className="mt-1 text-[11px] text-muted">Edit it if you want something different. {draft.trim().length}/160</p>

          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <button type="button" className={SECONDARY_BUTTON} onClick={onClose} disabled={busy}>
              Cancel
            </button>
            <button
              type="button"
              className={PRIMARY_BUTTON}
              disabled={busy || draft.trim().length < 2}
              onClick={() => onApprove(draft.trim())}
            >
              {busy ? 'Starting…' : 'Approve and generate'}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  )
}
