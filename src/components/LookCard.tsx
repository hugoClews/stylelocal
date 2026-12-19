'use client'

import { useState } from 'react'
import type { DialogLook, LookItem, SavedLook } from '@/lib/client/types'
import { Lightbox } from './Lightbox'
import { SEGMENT, SEGMENT_DANGER, SEGMENT_DIVIDER, SEGMENT_GROUP } from './ui'

export type CardLook = {
  /** Gallery id, present once the image has been saved (which happens immediately). */
  galleryId: string | null
  title: string
  image: string
  thumbnail?: string
  meta: string
  /** Pre-fills the expand dialog. */
  vibe: string
  /** Shown as a lineage badge on expanded looks. */
  from?: string | null
  dialog: DialogLook
}

export function fromGenerated(item: LookItem, vibe: string, parentTitle?: string): CardLook {
  return {
    galleryId: item.gallery_id ?? null,
    title: item.title,
    image: item.image,
    vibe,
    meta: item.stage === 'variation' ? 'Expanded style' : 'Look ' + (item.id + 1),
    from: item.stage === 'variation' ? (parentTitle ?? null) : null,
    dialog: item,
  }
}

export function fromSaved(look: SavedLook): CardLook {
  const meta =
    look.stage === 'recovered'
      ? 'Recovered from an earlier session'
      : look.stage === 'recolour'
        ? 'Local colour edit'
        : look.stage === 'variation'
          ? 'Expanded style'
          : 'Original look'
  return {
    galleryId: look.id,
    title: look.title,
    image: look.image,
    thumbnail: look.thumbnail,
    vibe: look.vibe,
    meta: meta + ' · ' + look.vibe,
    dialog: look,
  }
}

/** Full-width primary, matching the pinned action in the sheets. */
const CARD_PRIMARY =
  'w-full rounded-field bg-action px-3 py-2.5 text-center text-[11px] font-semibold text-action-ink transition ' +
  'hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40'

/**
 * One look, one card, everywhere. The same actions are available on a freshly generated
 * look and on anything in the saved gallery — there is no stage that unlocks them.
 *
 * Shares the sheet language: the image leads, the title sits over a scrim, and one
 * primary action carries the weight.
 */
export function LookCard({
  look,
  busy,
  description,
  onExpand,
  onShop,
  onItems,
  onDelete,
}: {
  look: CardLook
  busy?: boolean
  description?: React.ReactNode
  onExpand: (look: CardLook) => void
  onShop: (look: CardLook) => void
  onItems: (look: DialogLook) => void
  onDelete?: (look: CardLook) => void
}) {
  const saved = Boolean(look.galleryId)
  const [zoomed, setZoomed] = useState(false)
  return (
    <article className="group flex min-w-0 flex-col overflow-hidden rounded-dialog border border-line bg-surface transition hover:border-selected">
      <div className="relative">
        {/* The card shows a cropped thumbnail; the zoom shows the whole uncropped image. */}
        <button
          type="button"
          onClick={() => setZoomed(true)}
          aria-label={`View ${look.title} full screen`}
          className="block w-full cursor-zoom-in"
        >
          <img
            src={look.thumbnail || look.image}
            alt={look.title + ' try-on'}
            loading="lazy"
            className="aspect-2/3 w-full bg-image object-cover object-[center_14%]"
          />
        </button>
        {/* Overlays ignore pointer events so the whole picture stays one click target. */}
        {look.from ? (
          <span className="pointer-events-none absolute top-2.5 left-2.5 max-w-[88%] truncate rounded-pill bg-surface/90 px-2.5 py-1 text-[9px] font-bold tracking-[0.1em] text-ink uppercase">
            from {look.from}
          </span>
        ) : null}
        {/* Scrim keeps the overlaid title legible whatever the photograph does. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-b from-transparent to-black/85" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 px-3 pb-3">
          <strong className="block text-[13px] leading-snug font-semibold text-white">{look.title}</strong>
          <small className="mt-0.5 block truncate text-[10px] text-white/70">{look.meta}</small>
        </div>
      </div>
      <Lightbox src={zoomed ? look.image : null} alt={look.title} onClose={() => setZoomed(false)} />

      <div className="flex flex-1 flex-col gap-2 p-3">
        {description}
        <button
          type="button"
          className={CARD_PRIMARY + ' mt-auto'}
          disabled={!saved || busy}
          title={saved ? undefined : 'Available once this image finishes saving'}
          onClick={() => onExpand(look)}
        >
          Expand styles →
        </button>
        <div className={SEGMENT_GROUP}>
          <button
            type="button"
            className={SEGMENT}
            disabled={!saved}
            onClick={() => onShop(look)}
            aria-label={'Find similar items for ' + look.title}
          >
            Find similar
          </button>
          <span aria-hidden="true" className={SEGMENT_DIVIDER} />
          <button type="button" className={SEGMENT} onClick={() => onItems(look.dialog)}>
            View items
          </button>
          {onDelete ? (
            <>
              <span aria-hidden="true" className={SEGMENT_DIVIDER} />
              <button
                type="button"
                className={SEGMENT_DANGER}
                aria-label={'Delete saved ' + look.title}
                title="Delete this saved look"
                onClick={() => onDelete(look)}
              >
                ✕
              </button>
            </>
          ) : null}
        </div>
      </div>
    </article>
  )
}
