'use client'

import { useMemo, useState } from 'react'
import type { GarmentItem, SavedLook } from '@/lib/client/types'
import { FIELD_INPUT, QUIET_BUTTON, SECONDARY_BUTTON, SECTION_LABEL } from './ui'

/**
 * Every garment cut out of a finished look, as a wardrobe you can shop from.
 * Picking items builds a combination; the tray at the bottom tries it on.
 */
export function ItemsPanel({
  items,
  looks,
  selected,
  busy,
  onToggle,
  onClear,
  onTryOn,
  onRetryFailed,
}: {
  items: GarmentItem[]
  looks: SavedLook[]
  selected: string[]
  busy: boolean
  onToggle: (id: string) => void
  onClear: () => void
  onTryOn: () => void
  onRetryFailed: () => void
}) {
  const [query, setQuery] = useState('')

  const matched = useMemo(() => {
    const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
    if (!words.length) return items
    return items.filter((item) => {
      const text = `${item.label} ${item.look_title} ${item.vibe}`.toLocaleLowerCase()
      return words.every((word) => text.includes(word))
    })
  }, [items, query])

  const pending = items.filter((item) => item.status === 'pending').length
  const failed = items.filter((item) => item.status === 'error').length
  const chosen = items.filter((item) => selected.includes(item.id))
  const baseLook = chosen.length ? looks.find((look) => look.id === chosen[0].look_id) : undefined

  return (
    <section className={'panel mb-5 p-5 sm:p-6 ' + (selected.length ? 'pb-28' : '')}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="text-xl font-normal tracking-[-0.03em] text-ink sm:text-2xl">Items</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Every garment cut out of a finished look. Pick a few from any looks and try the combination on.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted">
            {items.length} item{items.length === 1 ? '' : 's'}
            {pending ? ` · ${pending} still cutting out` : ''}
            {failed ? ` · ${failed} unavailable` : ''}
          </span>
          {failed ? (
            <button type="button" className={SECONDARY_BUTTON} onClick={onRetryFailed}>
              Retry {failed} unavailable
            </button>
          ) : null}
        </div>
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-muted">
          Nothing here yet. Start a batch with “Also cut out the individual garments” switched on and each finished
          look will add its garments.
        </p>
      ) : (
        <>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search garments — jacket, olive, wool…"
            aria-label="Search garment items"
            className={FIELD_INPUT + ' mb-4 max-w-[430px]'}
          />

          <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 lg:grid-cols-6 xl:grid-cols-8">
            {matched.map((item) => {
              const on = selected.includes(item.id)
              const ready = item.status === 'ready'
              return (
                <button
                  key={item.id}
                  type="button"
                  disabled={!ready}
                  aria-pressed={on}
                  onClick={() => onToggle(item.id)}
                  title={item.status === 'error' ? 'This cut-out could not be generated' : item.label}
                  className={
                    'group overflow-hidden rounded-dialog border text-left transition ' +
                    (on ? 'border-action ring-2 ring-action' : 'border-line hover:border-selected') +
                    (ready ? '' : ' cursor-not-allowed opacity-50')
                  }
                >
                  <div className="relative">
                    {ready ? (
                      <img
                        src={item.thumbnail}
                        alt={item.label}
                        loading="lazy"
                        className="aspect-square w-full bg-image object-contain p-1.5"
                      />
                    ) : (
                      <div
                        className={
                          'flex aspect-square w-full items-center justify-center bg-image px-2 text-center text-[10px] text-muted ' +
                          (item.status === 'pending' ? 'animate-pulse' : '')
                        }
                      >
                        {item.status === 'pending' ? 'Cutting out…' : 'Unavailable'}
                      </div>
                    )}
                    {on ? (
                      <span className="absolute top-1.5 right-1.5 rounded-pill bg-action px-2 py-0.5 text-[9px] font-bold text-action-ink">
                        ✓
                      </span>
                    ) : null}
                  </div>
                  <div className="bg-surface px-2 pt-1.5 pb-2">
                    <strong className="line-clamp-2 block text-[11px] leading-snug font-semibold text-ink">
                      {item.label}
                    </strong>
                    <small className="mt-0.5 block truncate text-[10px] text-muted">{item.look_title}</small>
                  </div>
                </button>
              )
            })}
          </div>
          {matched.length === 0 ? <p className="text-sm text-muted">No garments match this search.</p> : null}
        </>
      )}

      {selected.length ? (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface px-4 py-3 shadow-[0_-8px_24px_#00000014] sm:px-7">
          <div className="mx-auto flex max-w-[1540px] flex-wrap items-center gap-3">
            <div className="flex -space-x-2">
              {chosen.slice(0, 6).map((item) => (
                <img
                  key={item.id}
                  src={item.thumbnail}
                  alt=""
                  className="h-10 w-10 rounded-pill border border-line bg-surface object-contain p-0.5"
                />
              ))}
            </div>
            <div className="min-w-0">
              <span className={SECTION_LABEL}>Combination</span>
              <p className="truncate text-xs text-ink">{chosen.map((item) => item.label).join(' · ')}</p>
            </div>
            <div className="ml-auto flex items-center gap-3">
              <button type="button" className={QUIET_BUTTON} onClick={onClear}>
                Clear
              </button>
              <button
                type="button"
                className="rounded-field bg-action px-5 py-3 text-sm font-semibold text-action-ink transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
                disabled={busy || !baseLook}
                onClick={onTryOn}
                title={baseLook ? `Generated on ${baseLook.title}` : 'The source look for these items is unavailable'}
              >
                Try this on →
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  )
}
