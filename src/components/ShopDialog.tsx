'use client'

import { useEffect, useRef, useState } from 'react'
import { formatKr, get, post } from '@/lib/client/api'
import type { ShoppingState } from '@/lib/client/types'
import type { CardLook } from './LookCard'
import { SHEET, SHEET_FOOT, SHEET_LABEL, SHEET_QUIET } from './ui'
import { useDialogCancel } from './useDialogCancel'

const DEPARTMENTS: Record<string, string> = { mens: 'men’s', womens: 'women’s', unisex: 'unisex' }

/**
 * Comparable retailer listings for one look, on demand. Each result is a similar product,
 * never the exact generated garment, and no price is shown unless it was actually parsed.
 */
export function ShopDialog({
  look,
  department,
  city,
  onClose,
}: {
  look: CardLook | null
  department: string
  city: string
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [state, setState] = useState<ShoppingState>({ status: 'idle' })
  const galleryId = look?.galleryId ?? null

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    if (look && !dialog.open) dialog.showModal()
    if (!look && dialog.open) dialog.close()
  }, [look])

  // Start the search when a look opens, then poll until it settles. The flag makes a
  // closed dialog (or a switch to another look) abandon its own polling loop.
  useEffect(() => {
    if (!galleryId) return
    let cancelled = false
    setState({ status: 'pending' })
    void (async () => {
      try {
        let current = await post<ShoppingState>(`/api/gallery/${galleryId}/shop`, { department })
        if (cancelled) return
        setState(current)
        while (!cancelled && current.status === 'pending') {
          await new Promise((resolve) => setTimeout(resolve, 1500))
          if (cancelled) return
          current = await get<ShoppingState>(`/api/gallery/${galleryId}/shop`, 'Shopping search unavailable.')
          if (cancelled) return
          setState(current)
        }
      } catch (error) {
        if (!cancelled) {
          setState({ status: 'error', error: error instanceof Error ? error.message : 'Shopping search failed.' })
        }
      }
    })()
    return () => {
      cancelled = true
    }
  }, [galleryId, department])

  const mapHref = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('clothing stores ' + city)

  useDialogCancel(dialogRef, look !== null, onClose)

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="shopTitle"
      onClick={(event) => {
        if (event.target === dialogRef.current) onClose()
      }}
      className={SHEET}
    >
      {look ? (
        <>
          <div className="relative">
            <img
              src={look.thumbnail || look.image}
              alt={look.title + ', the look being priced'}
              className="h-[208px] w-full bg-image object-cover object-[center_18%]"
            />
            <div className="absolute inset-x-0 bottom-0 h-32 bg-gradient-to-b from-transparent to-black/85" />
            <div className="absolute inset-x-0 bottom-0 px-6 pb-5">
              <span className="inline-block rounded-pill bg-surface/90 px-2.5 py-1 text-[9px] font-bold tracking-[0.14em] text-ink uppercase">
                Similar items
              </span>
              <h2 id="shopTitle" className="mt-3 text-[21px] leading-tight font-medium tracking-[-0.03em] text-white">
                {look.title}
              </h2>
            </div>
          </div>

          <div className="px-6 py-6">
            <p className="text-[11px] leading-relaxed text-muted">
              Live {DEPARTMENTS[department] ?? 'selected'}-department listings from Magasin.dk. Comparable products,
              not the exact AI-generated garment; stock, fit and sizing are not checked.
            </p>

            {state.status === 'pending' ? (
              <div className="mt-6 flex items-center gap-3 text-sm text-muted">
                <span className="relative inline-flex h-2 w-2" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-ink opacity-60" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-ink" />
                </span>
                Searching current listings…
              </div>
            ) : null}
            {state.status === 'error' ? <p className="mt-6 text-sm text-danger">{state.error}</p> : null}

            {state.status === 'ready' ? (
              <>
                <div className="mt-4 rounded-field bg-action px-4 py-3.5 text-action-ink">
                  <span className="text-[9px] font-bold tracking-[0.13em] uppercase opacity-75">
                    Rough outfit total
                  </span>
                  <b className="mt-1 block text-lg font-semibold">
                    {state.look.rough_total_kr
                      ? `${state.look.rough_total_kr.map(formatKr).join('–')} kr.`
                      : 'Unavailable'}
                  </b>
                </div>
                {!state.look.rough_total_kr ? (
                  <p className="mt-2 text-[11px] text-muted">
                    A full total needs every item to have a listed price.
                  </p>
                ) : null}

                <div className="mt-3 flex flex-col gap-2">
                  {state.look.items.map((part, index) => (
                    <div key={(part.label ?? '') + index} className="rounded-field bg-image px-4 py-3">
                      <div className="flex items-baseline gap-3">
                        <strong className="text-[13px] font-semibold text-ink">{part.label}</strong>
                        <span className="ml-auto text-[13px] font-semibold whitespace-nowrap text-ink">
                          {part.range_kr ? part.range_kr.map(formatKr).join('–') : '—'}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-muted">
                        {part.range_kr ? `${(part.products ?? []).length} listings · ${part.source}` : 'No verified price found'}
                      </p>
                      {(part.products ?? []).slice(0, 2).map((product) => (
                        <a
                          key={product.url}
                          href={product.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mt-1.5 block text-[11px] text-ink underline underline-offset-2"
                        >
                          {product.name} · {formatKr(product.price_kr)} kr. ↗
                        </a>
                      ))}
                      <a
                        href={part.search_url || 'https://www.magasin.dk/soeg/'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 block text-[11px] text-muted underline underline-offset-2"
                      >
                        See current search results ↗
                      </a>
                    </div>
                  ))}
                </div>

                <div className={SHEET_LABEL + ' mt-5'}>Nearby</div>
                <a
                  href={mapHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 block rounded-field border border-line px-4 py-3 text-[13px] text-ink no-underline transition hover:border-selected"
                >
                  Find clothing stores in {city} ↗
                </a>
              </>
            ) : null}
          </div>

          <div className={SHEET_FOOT}>
            <div className="flex items-center justify-between">
              <button type="button" className={SHEET_QUIET} onClick={onClose}>
                Close
              </button>
              <span className="text-[11px] text-muted">Prices change — verify with the retailer</span>
            </div>
          </div>
        </>
      ) : null}
    </dialog>
  )
}
