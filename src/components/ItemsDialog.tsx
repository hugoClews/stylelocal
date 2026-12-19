'use client'

import { useEffect, useRef, useState } from 'react'
import type { DialogLook, SavedLook } from '@/lib/client/types'
import { CutoutPicker } from './CutoutPicker'
import { Lightbox } from './Lightbox'
import { SHEET_FOOT, SHEET_LABEL, SHEET_QUIET, SHEET_WIDE } from './ui'
import { useDialogCancel } from './useDialogCancel'

function lookId(look: DialogLook): string | null {
  if (look.gallery_id) return look.gallery_id
  return /^\/gallery\/([a-f0-9]{32})\.png$/.exec(String(look.image ?? ''))?.[1] ?? null
}

type BodyProps = {
  look: DialogLook
  costUsd: number | null
  onItemsQueued: () => void
  savedLooks: SavedLook[]
  onClose: () => void
  onZoom: () => void
}

/**
 * One look: its image, what the vision model saw in it, and which garments to cut out.
 * Mounted per look (keyed by id), so opening a different look resets this state.
 */
function ItemsBody({ look, costUsd, onItemsQueued, savedLooks, onClose, onZoom }: BodyProps) {
  const id = lookId(look)
  const savedRow = id ? savedLooks.find((row) => row.id === id) : undefined
  const observed = look.description ?? savedRow?.description ?? null
  const image = look.image || ''

  return (
    <>
      <div className="px-6 pt-6">
        <span className={SHEET_LABEL}>In this look</span>
        <h2 id="itemsTitle" className="mt-2 pr-10 text-[21px] leading-tight font-medium tracking-[-0.03em]">
          {look.title}
        </h2>

        {image ? (
          <button
            type="button"
            onClick={onZoom}
            aria-label="View this look full screen"
            className="mx-auto mt-4 block cursor-zoom-in rounded-field border border-line p-0 transition hover:border-ink"
          >
            <img
              src={image}
              alt={'Outfit image: ' + look.title}
              className="block max-h-[320px] w-auto max-w-full rounded-field object-contain"
            />
          </button>
        ) : null}

        {observed ? (
          <div className="mt-4 rounded-field bg-image p-4">
            <strong className="text-xs font-semibold">Visible outfit details · image estimate</strong>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              {observed.summary} · {observed.style}
            </p>
            <ul className="mt-2 flex flex-col gap-1 text-[11px] text-muted">
              {observed.items.map((part, index) => (
                <li key={part.type + index}>
                  {[part.type, part.colour, part.material, part.fit, part.details].filter(Boolean).join(' · ')}
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {id ? (
          <CutoutPicker lookId={id} costUsd={costUsd} onQueued={onItemsQueued} />
        ) : (
          <p className="mt-4 text-xs text-muted">Wait for this look to finish saving before cutting out garments.</p>
        )}
      </div>

      <div className={SHEET_FOOT + ' mt-6'}>
        <div className="flex items-center justify-between">
          <button type="button" className={SHEET_QUIET} onClick={onClose}>
            Close
          </button>
          <span className="text-[11px] text-muted">Cut-outs appear in Items when they finish</span>
        </div>
      </div>
    </>
  )
}

/** Modal shell: what is in a look, and which of its garments to cut out. */
export function ItemsDialog({
  look,
  savedLooks,
  costUsd,
  onItemsQueued,
  onClose,
}: {
  look: DialogLook | null
  savedLooks: SavedLook[]
  costUsd: number | null
  onItemsQueued: () => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [zoomed, setZoomed] = useState(false)

  // Opening and closing follow the `look` prop, so Escape and the backdrop agree with it.
  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (look && !dialog.open) dialog.showModal()
    if (!look && dialog.open) dialog.close()
    if (!look) setZoomed(false)
  }, [look])

  // Escape dismisses the zoom first, leaving the sheet where it was.
  useDialogCancel(dialogRef, look !== null, onClose, () => {
    // Escape dismisses the zoom first, leaving the sheet where it was.
    if (!zoomed) return false
    setZoomed(false)
    return true
  })

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="itemsTitle"
      onClick={(event) => {
        if (event.target === dialogRef.current && !zoomed) onClose()
      }}
      className={SHEET_WIDE + ' relative'}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute top-3 right-3 z-10 flex h-8 w-8 cursor-pointer items-center justify-center rounded-full border border-line bg-surface text-base leading-none text-muted transition hover:border-ink hover:text-ink"
      >
        ×
      </button>
      {look ? (
        <ItemsBody
          key={lookId(look) ?? look.image ?? look.title}
          look={look}
          savedLooks={savedLooks}
          costUsd={costUsd}
          onItemsQueued={onItemsQueued}
          onClose={onClose}
          onZoom={() => setZoomed(true)}
        />
      ) : null}
      <Lightbox
        src={zoomed && look ? look.image || null : null}
        alt={look ? 'Outfit image: ' + look.title : 'Outfit image'}
        onClose={() => setZoomed(false)}
      />
    </dialog>
  )
}
