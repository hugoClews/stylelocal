'use client'

import { useEffect, useRef, useState } from 'react'
import { ACCESSORY_OPTIONS } from '@/lib/client/api'
import type { CardLook } from './LookCard'
import {
  SHEET,
  SHEET_CHIP,
  SHEET_CHIP_ON,
  SHEET_CONSENT,
  SHEET_DIVIDER,
  SHEET_FOOT,
  SHEET_INPUT,
  SHEET_LABEL,
  SHEET_PRIMARY,
  SHEET_QUIET,
  SHEET_SUGGESTION,
} from './ui'
import { useDialogCancel } from './useDialogCancel'

/** One-tap starting points, so an empty field is never the thing that stalls you. */
const SUGGESTIONS = ['Warmer tones', 'More tailored', 'Lighter layers', 'Sharper tailoring']

/**
 * Expanding is the only forward motion in the app: pick a look, say where to take it,
 * and two more images are generated from that image — not from the original upload.
 *
 * The sheet opens on the look itself (hero image, title set over it) rather than on a
 * form, then stacks compact labelled sections above one pinned action.
 */
export function ExpandDialog({
  look,
  defaultVibe,
  costUsd,
  onClose,
  onExpand,
}: {
  look: CardLook | null
  defaultVibe: string
  costUsd: number | null
  onClose: () => void
  onExpand: (galleryId: string, vibe: string, accessories: string[]) => Promise<void>
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [vibe, setVibe] = useState('')
  const [consent, setConsent] = useState(false)
  const [accessories, setAccessories] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (look && !dialog.open) dialog.showModal()
    if (!look && dialog.open) dialog.close()
  }, [look])

  // A freshly opened sheet starts from the look's own vibe, with consent withheld.
  useEffect(() => {
    if (!look) return
    setVibe(defaultVibe)
    setConsent(false)
    setAccessories(new Set())
    setBusy(false)
  }, [look, defaultVibe])

  const ready = Boolean(look?.galleryId) && vibe.trim().length >= 2 && consent

  const submit = async () => {
    if (!look?.galleryId || busy || !ready) return
    setBusy(true)
    try {
      await onExpand(look.galleryId, vibe.trim(), [...accessories])
      onClose()
    } finally {
      setBusy(false)
    }
  }

  const toggle = (value: string) =>
    setAccessories((current) => {
      const next = new Set(current)
      if (next.has(value)) next.delete(value)
      else next.add(value)
      return next
    })

  // Escape must not dismiss the sheet mid-request, and must keep React's state in step.
  useDialogCancel(dialogRef, look !== null, onClose, () => busy)

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="expandTitle"
      onClick={(event) => {
        if (event.target === dialogRef.current && !busy) onClose()
      }}
      className={SHEET}
    >
      {look ? (
        <>
          <div className="relative">
            <img
              src={look.thumbnail || look.image}
              alt={look.title + ', the look being expanded'}
              className="h-[272px] w-full bg-image object-cover object-[center_18%]"
            />
            {/* Scrim keeps the overlaid title legible whatever the photograph does. */}
            <div className="absolute inset-x-0 bottom-0 h-40 bg-gradient-to-b from-transparent to-black/85" />
            <div className="absolute inset-x-0 bottom-0 px-6 pb-5">
              <span className="inline-block rounded-pill bg-surface/90 px-2.5 py-1 text-[9px] font-bold tracking-[0.14em] text-ink uppercase">
                Expand styles
              </span>
              <h2 id="expandTitle" className="mt-3 text-[23px] leading-tight font-medium tracking-[-0.03em] text-white">
                {look.title}
              </h2>
              <p className="mt-1 text-xs text-white/75">
                Two new looks from this image{costUsd ? ` · ≈ $${(costUsd * 2).toFixed(2)}` : ''}
              </p>
            </div>
          </div>

          <div className="px-6 py-6">
            <label className={SHEET_LABEL} htmlFor="expandVibe">
              Where should these go?
            </label>
            <input
              id="expandVibe"
              maxLength={160}
              value={vibe}
              onChange={(event) => setVibe(event.target.value)}
              placeholder="e.g. same look, warmer evening tones"
              autoComplete="off"
              className={SHEET_INPUT}
            />
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {SUGGESTIONS.map((suggestion) => (
                <button key={suggestion} type="button" className={SHEET_SUGGESTION} onClick={() => setVibe(suggestion)}>
                  {suggestion}
                </button>
              ))}
            </div>

            <div className={SHEET_DIVIDER} />

            <span className={SHEET_LABEL}>Add accessories</span>
            <div className="mt-2.5 flex flex-wrap gap-2">
              {ACCESSORY_OPTIONS.map((option) => {
                const on = accessories.has(option.value)
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggle(option.value)}
                    className={on ? SHEET_CHIP_ON : SHEET_CHIP}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>

            <label className={SHEET_CONSENT}>
              <input
                type="checkbox"
                checked={consent}
                onChange={(event) => setConsent(event.target.checked)}
                className="mt-0.5 accent-[var(--ink)]"
              />
              I agree to resend this saved image for two new edits and analyse only the newly generated results for
              searchable clothing descriptions.
            </label>
          </div>

          <div className={SHEET_FOOT}>
            <button type="button" className={SHEET_PRIMARY} disabled={!ready || busy} onClick={submit}>
              {busy ? 'Starting…' : 'Generate 2 more looks →'}
            </button>
            <div className="mt-3 flex items-center justify-between">
              <button type="button" className={SHEET_QUIET} disabled={busy} onClick={onClose}>
                Cancel
              </button>
              <span className="text-[11px] text-muted">
                2 images{costUsd ? ` · ≈ $${(costUsd * 2).toFixed(2)}` : ''}
              </span>
            </div>
          </div>
        </>
      ) : null}
    </dialog>
  )
}
