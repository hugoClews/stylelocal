'use client'

import { useCallback, useEffect, useState } from 'react'
import { get, post } from '@/lib/client/api'
import { SECONDARY_BUTTON, SECTION_LABEL } from './ui'

type Garment = {
  index: number
  label: string
  status: 'none' | 'pending' | 'ready' | 'error'
  item_id: string | null
}

const STATE_LABEL: Record<Garment['status'], string> = {
  none: '',
  pending: 'cutting out…',
  ready: 'in Items',
  error: 'failed',
}

/**
 * The garment list as plain text, with a tick box per garment. Nothing is cut out unless
 * it is chosen here — cut-outs are the most expensive thing the app can do per look, so
 * they are never generated on the owner's behalf.
 */
export function CutoutPicker({
  lookId,
  costUsd,
  onQueued,
}: {
  lookId: string
  costUsd: number | null
  onQueued: () => void
}) {
  const [garments, setGarments] = useState<Garment[] | null>(null)
  const [picked, setPicked] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const result = await get<{ garments: Garment[] }>(`/api/gallery/${lookId}/items`, 'Could not read this look.')
      setGarments(result.garments)
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not read this look.')
    }
  }, [lookId])

  useEffect(() => {
    void load()
  }, [load])

  const outstanding = (garments ?? []).filter((row) => row.status === 'none' || row.status === 'error')

  const cutOut = async () => {
    if (!picked.length || busy) return
    setBusy(true)
    setNote(null)
    try {
      const result = await post<{ queued: number }>(`/api/gallery/${lookId}/items`, { indexes: picked })
      setPicked([])
      setNote(`Cutting out ${result.queued} garment${result.queued === 1 ? '' : 's'}. They appear in Items when ready.`)
      await load()
      onQueued()
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'Could not start those cut-outs.')
    } finally {
      setBusy(false)
    }
  }

  if (!garments || !garments.length) return null

  return (
    <div className="mt-4 rounded-field bg-image p-4">
      <span className={SECTION_LABEL}>Cut out garments</span>
      <p className="mt-1 text-[11px] leading-relaxed text-muted">
        Pick the pieces worth keeping as separate images. Each one is a generated image
        {costUsd ? ` costing about $${costUsd.toFixed(3)}` : ''}; nothing is cut out unless you ask.
      </p>

      <ul className="mt-3 flex flex-col gap-1.5">
        {garments.map((row) => {
          const done = row.status === 'ready' || row.status === 'pending'
          return (
            <li key={row.index}>
              <label
                className={
                  'flex items-start gap-2.5 text-xs leading-snug ' +
                  (done ? 'text-muted' : 'cursor-pointer text-ink')
                }
              >
                <input
                  type="checkbox"
                  disabled={done || busy}
                  checked={picked.includes(row.index)}
                  onChange={() =>
                    setPicked((current) =>
                      current.includes(row.index)
                        ? current.filter((value) => value !== row.index)
                        : [...current, row.index],
                    )
                  }
                  className="mt-0.5 accent-[var(--ink)]"
                />
                <span className="min-w-0">
                  {row.label}
                  {row.status !== 'none' ? (
                    <em className="ml-1.5 text-[10px] not-italic text-muted">· {STATE_LABEL[row.status]}</em>
                  ) : null}
                </span>
              </label>
            </li>
          )
        })}
      </ul>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" className={SECONDARY_BUTTON} disabled={!picked.length || busy} onClick={cutOut}>
          {busy ? 'Starting…' : `Cut out ${picked.length || ''}`.trim()}
        </button>
        {outstanding.length > 1 ? (
          <button
            type="button"
            className="text-xs text-muted transition hover:text-ink"
            onClick={() => setPicked(outstanding.map((row) => row.index))}
          >
            Select all {outstanding.length}
          </button>
        ) : null}
        <span className="text-[11px] text-muted">
          {picked.length && costUsd ? `≈ $${(picked.length * costUsd).toFixed(2)}` : ''}
        </span>
      </div>

      {note ? (
        <p role="status" className="mt-2 text-[11px] leading-relaxed text-muted">
          {note}
        </p>
      ) : null}
    </div>
  )
}
