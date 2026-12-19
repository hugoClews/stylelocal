'use client'

import { useMemo, useState } from 'react'
import { matchesSavedLook } from '@/lib/client/search'
import type { DialogLook, SavedLook } from '@/lib/client/types'
import { fromSaved, LookCard, type CardLook } from './LookCard'
import { FIELD_INPUT } from './ui'

/** The saved gallery: the same cards and the same actions as a live session. */
export function SavedPanel({
  looks,
  loadError,
  busy,
  onExpand,
  onShop,
  onItems,
  onDelete,
}: {
  looks: SavedLook[]
  loadError: boolean
  busy: boolean
  onExpand: (look: CardLook) => void
  onShop: (look: CardLook) => void
  onItems: (look: DialogLook) => void
  onDelete: (look: CardLook) => void
}) {
  const [query, setQuery] = useState('')
  const matched = useMemo(() => looks.filter((look) => matchesSavedLook(look, query)), [looks, query])

  return (
    <section className="panel mb-5 p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h2 className="text-xl font-normal tracking-[-0.03em] text-ink sm:text-2xl">Saved looks</h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Every finished image is saved here automatically. Expand or shop any of them at any time.
          </p>
        </div>
        <span className="text-xs text-muted">{loadError ? 'Gallery unavailable' : `${looks.length} saved`}</span>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <input
          id="savedSearch"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search colours, items, styles — olive, wool, relaxed…"
          autoComplete="off"
          aria-label="Search saved outfits"
          className={FIELD_INPUT + ' min-w-[200px] max-w-[430px] flex-1'}
        />
        <span role="status" aria-live="polite" className="text-xs text-muted">
          {query.trim() ? `${matched.length} of ${looks.length} matching` : ''}
        </span>
      </div>

      {matched.length === 0 ? (
        <p className="text-sm text-muted">
          {looks.length
            ? 'No saved looks match this search. Try a colour, item or style.'
            : 'Your generated looks will appear here as soon as each image finishes.'}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
          {matched.map((look) => (
            <LookCard
              key={look.id}
              look={fromSaved(look)}
              busy={busy}
              description={
                <>
                  {/* Only shown when the optional body-match check ran and disagreed. */}
                  {look.figure_verdict === 'drift' ? (
                    <p className="mb-1 text-[11px] leading-snug font-semibold text-danger">
                      Body shape may have drifted{look.figure_note ? `: ${look.figure_note}` : '.'}
                    </p>
                  ) : null}
                  {look.description ? (
                    <p className="text-[11px] leading-snug text-muted">{look.description.summary}</p>
                  ) : look.description_status === 'pending' ? (
                    <p className="text-[11px] leading-snug text-muted">Analysing visible outfit details…</p>
                  ) : look.description_status ? (
                    <p className="text-[11px] leading-snug text-muted">
                      Image description unavailable; recipe labels remain searchable.
                    </p>
                  ) : null}
                </>
              }
              onExpand={onExpand}
              onShop={onShop}
              onItems={onItems}
              onDelete={onDelete}
            />
          ))}
        </div>
      )}
    </section>
  )
}
