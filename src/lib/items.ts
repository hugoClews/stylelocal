import { chmodSync, existsSync } from 'node:fs'
import { open, readFile, unlink } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import {
  failedItems,
  insertItem,
  itemsForLook,
  markItemFailed,
  markItemReady,
  resetItemToPending,
  savedLook,
} from './db'
import { newId } from './gallery'
import { generateImageEdit } from './images'
import { GALLERY, ITEM_THUMBS, ITEMS, ensurePrivateDir } from './paths'
import { recordError } from './log'
import type { SavedLook } from './db'

/**
 * Cut-outs: one isolated product image per garment of a saved look, so the owner can mix
 * garments from different looks into a new combination.
 *
 * These are extracted from the generated look image rather than invented from the label,
 * so the cut-out shows the garment that actually appeared on the person.
 */
function cutoutPrompt(label: string, siblings: string[]): string {
  const others = siblings.filter((other) => other !== label)
  return (
    `From this outfit photograph, produce an isolated product photograph of ONE garment: ${label}. ` +
    'The finished image must contain that single garment and nothing else. ' +
    'Show it laid flat or on an invisible mannequin, centred and fully visible on a plain ' +
    'neutral light-grey background. ' +
    (others.length
      ? `Remove every other garment worn in the photograph (${others.join(', ')}) completely — none of them may ` +
        'appear anywhere in the result, not even partially or in the background. '
      : '') +
    'Do not include the person, any body part, hands, face, hair, skin, props, text or logos. ' +
    'Keep the garment’s colour, pattern, texture and cut exactly as they appear in the photograph. ' +
    'This is a catalogue-style cut-out of a garment seen in the image, not a new design.'
  )
}

async function makeItemThumbnail(file: string) {
  ensurePrivateDir(ITEM_THUMBS)
  const target = path.join(ITEM_THUMBS, path.basename(file, '.png') + '.webp')
  try {
    await sharp(file).resize({ width: 320, height: 320, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toFile(target)
    chmodSync(target, 0o600)
  } catch {
    await unlink(target).catch(() => undefined)
  }
}

/** Generate one cut-out and record the outcome; never throws into the queue. */
async function cutOne(itemId: string, saved: SavedLook, index: number, label: string, siblings: string[]) {
  try {
    const lookImage = path.join(GALLERY, saved.id + '.png')
    const source = 'data:image/png;base64,' + (await readFile(lookImage)).toString('base64')
    const prompt = cutoutPrompt(label, siblings)
    const data = await generateImageEdit(source, prompt, {
      kind: 'cut-out',
      subject: label,
    })
    ensurePrivateDir(ITEMS)
    const file = path.join(ITEMS, itemId + '.png')
    const handle = await open(file, 'w', 0o600)
    try {
      await handle.writeFile(data)
    } finally {
      await handle.close()
    }
    chmodSync(file, 0o600)
    await makeItemThumbnail(file)
    markItemReady(itemId)
  } catch (error) {
    markItemFailed(itemId)
    recordError('Cut-out', error, label)
  }
}

/**
 * One worker for the whole app. Cut-outs are strictly background work: they must never
 * compete with the look batch, which already runs two provider calls at a time.
 */
const globalForQueue = globalThis as unknown as { stylelocalItemQueue?: Promise<void> }

function enqueue(task: () => Promise<void>) {
  const previous = globalForQueue.stylelocalItemQueue ?? Promise.resolve()
  globalForQueue.stylelocalItemQueue = previous
    .catch(() => undefined)
    .then(task)
    .catch((error: unknown) => {
      recordError('Cut-out queue', error)
    })
}

/**
 * Queue cut-outs for the garments the owner picked, by their index in the look's recipe.
 * Nothing is generated automatically: every cut-out here is one the owner asked for.
 * Garments already cut out are skipped; failed ones are re-queued.
 */
export function scheduleSelectedItems(lookId: string, indexes: number[]): number {
  const saved = savedLook(lookId)
  if (!saved) return 0
  const lookImage = path.join(GALLERY, lookId + '.png')
  if (!existsSync(lookImage)) return 0

  const labels = saved.parts.map((part) => String(part.label ?? '').trim()).filter(Boolean)
  const existing = new Map(itemsForLook(lookId).map((row) => [row.part_index, row]))
  let queued = 0

  for (const index of [...new Set(indexes)]) {
    const label = String(saved.parts[index]?.label ?? '').trim()
    if (!label) continue
    const already = existing.get(index)
    if (already?.status === 'ready' || already?.status === 'pending') continue

    if (already) {
      resetItemToPending(already.id)
      enqueue(() => cutOne(already.id, saved, index, label, labels))
    } else {
      const id = newId()
      insertItem({ id, lookId, index, label, query: String(saved.parts[index]?.query ?? '') })
      enqueue(() => cutOne(id, saved, index, label, labels))
    }
    queued += 1
  }
  return queued
}

/** Re-queue every cut-out that failed, across all looks. Returns how many were queued. */
export function retryFailedItems(): number {
  const rows = failedItems()
  for (const row of rows) {
    const saved = savedLook(row.look_id)
    if (!saved || !existsSync(path.join(GALLERY, row.look_id + '.png'))) continue
    const labels = saved.parts.map((part) => String(part.label ?? '').trim()).filter(Boolean)
    resetItemToPending(row.id)
    enqueue(() => cutOne(row.id, saved, row.part_index, row.label, labels))
  }
  return rows.length
}

/** How many images a look will add, for the cost estimate shown before starting. */
export function cutoutCount(partCount: number): number {
  return Math.max(0, partCount)
}
