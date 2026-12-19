'use client'

import type { DialogLook, JobData, Palette } from '@/lib/client/types'
import { fromGenerated, LookCard, type CardLook } from './LookCard'

function PaletteStrip({ palette }: { palette: Palette }) {
  return (
    <details className="mb-5 rounded-field border border-line bg-surface px-4 py-3">
      <summary className="cursor-pointer list-none text-xs font-semibold text-ink">
        Suggested colours from your photo
        <span className="ml-3 inline-flex gap-1.5 align-middle">
          {palette.colours.map((colour) => (
            <span
              key={colour.hex + colour.name}
              aria-hidden="true"
              className="inline-block h-3.5 w-3.5 rounded-full border border-line align-middle"
              style={{ backgroundColor: colour.hex }}
            />
          ))}
        </span>
      </summary>
      <div className="mt-3 flex flex-wrap gap-3">
        {palette.colours.map((colour) => (
          <span key={'label-' + colour.hex + colour.name} className="flex items-center gap-2 text-xs">
            <span
              aria-hidden="true"
              className="h-5 w-5 rounded-full border border-line"
              style={{ backgroundColor: colour.hex }}
            />
            {colour.name} · {colour.hex}
          </span>
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-muted">{palette.reason}</p>
      <small className="mt-1 block text-[11px] leading-relaxed text-muted">
        Photo-based suggestions, not objectively ideal colours; your vibe always wins. Lighting and screens change how
        colours appear.
      </small>
    </details>
  )
}

/**
 * The whole session in one grid: the batch, plus any expansions appended after the look
 * they came from. No selection, no stages — every card offers the same actions.
 */
export function LooksGrid({
  data,
  busy,
  onExpand,
  onShop,
  onItems,
}: {
  data: JobData
  busy: boolean
  onExpand: (look: CardLook) => void
  onShop: (look: CardLook) => void
  onItems: (look: DialogLook) => void
}) {
  const titles = new Map(data.items.map((item) => [item.id, item.title]))

  // Expansions sit directly after their parent so a lineage reads left to right.
  const ordered = [...data.items].sort((a, b) => {
    const rootA = a.parent ?? a.id
    const rootB = b.parent ?? b.id
    if (rootA !== rootB) return rootA - rootB
    if (a.id === rootA) return -1
    if (b.id === rootB) return 1
    return a.id - b.id
  })

  const placeholders = data.phase === 'generating' ? Math.max(0, data.total - data.done) : 0

  return (
    <section className="panel mb-5 p-5 sm:p-6">
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-normal tracking-[-0.03em] text-ink sm:text-2xl">
          {data.phase === 'analyzing' ? 'Designing your looks' : 'Your looks'}
        </h2>
        <span className="text-xs text-muted">
          {data.items.length} image{data.items.length === 1 ? '' : 's'} · pick one and expand its style
        </span>
      </div>

      {data.palette ? <PaletteStrip palette={data.palette} /> : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {ordered.map((item) => (
          <LookCard
            key={item.id}
            look={fromGenerated(item, data.vibe, item.parent !== null ? titles.get(item.parent) : undefined)}
            busy={busy}
            onExpand={onExpand}
            onShop={onShop}
            onItems={onItems}
          />
        ))}
        {Array.from({ length: placeholders }, (_, offset) => (
          <div
            key={'placeholder-' + offset}
            className="flex aspect-2/3 animate-pulse items-center justify-center rounded-dialog border border-dashed border-line bg-image px-2 text-center text-[11px] text-muted"
          >
            Generating…
          </div>
        ))}
      </div>
    </section>
  )
}
