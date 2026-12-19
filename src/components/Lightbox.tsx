'use client'

import { useEffect, useRef } from 'react'

/**
 * Full-screen view of one image, drawn as an overlay rather than a second <dialog>.
 *
 * Stacking two modal dialogs is not viable here: one Escape makes Chrome fire `cancel` on
 * every open modal in the top layer, each with its own target, so the sheet underneath closed
 * along with the zoom. An overlay keeps exactly one dialog open, so the sheet owns Escape and
 * decides what it means — dismiss the zoom if it is up, otherwise close.
 */
export function Lightbox({ src, alt, onClose }: { src: string | null; alt: string; onClose: () => void }) {
  const latestClose = useRef(onClose)
  useEffect(() => {
    latestClose.current = onClose
  })
  useEffect(() => {
    if (!src) return
    // Escape closes the zoom even when there is no dialog above it to own the key. Inside a
    // sheet the dialog swallows Escape first and closes the zoom itself, which lands on the
    // same state, so handling it in both places is harmless.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') latestClose.current()
    }
    document.addEventListener('keydown', onKeyDown)
    // The page behind must not scroll while a full-screen image is up.
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.body.style.overflow = previous
    }
  }, [src])

  if (!src) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      onClick={onClose}
      className="fixed inset-0 z-50 flex cursor-zoom-out items-center justify-center bg-black/85 p-4 sm:p-8"
    >
      <img src={src} alt={alt} className="max-h-full max-w-full rounded-dialog object-contain shadow-sheet" />
      <button
        type="button"
        aria-label="Close full-screen image"
        onClick={onClose}
        className="absolute top-4 right-4 flex h-10 w-10 cursor-pointer items-center justify-center rounded-full bg-surface/90 text-lg leading-none text-ink shadow-sheet transition hover:bg-surface"
      >
        ×
      </button>
    </div>
  )
}
