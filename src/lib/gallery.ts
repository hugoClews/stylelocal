import { existsSync } from 'node:fs'
import { rename, unlink } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  deleteLookRow,
  insertLook,
  markDescriptionFailed,
  markDescriptionPending,
  savedLook,
  storeDescription,
} from './db'
import { locks } from './mutex'
import { GALLERY, GENERATED, ITEM_THUMBS, ITEMS, THUMBS } from './paths'
import { makeThumbnail } from './photo'
import { analyzeLookDescription } from './vision'
import type { Spec } from './plan'
import { recordError } from './log'
import { scheduleFigureCheck } from './figure'

/** A planned look plus the image it produced, once the edit has been written to disk. */
export type GeneratedItem = Spec & {
  image: string
  gallery_id?: string
  parent_id?: string | null
}

/** Looks currently being analysed or scanned; deletion waits for them, as before. */
const globalForScanning = globalThis as unknown as { stylelocalScanning?: Set<string> }

export function scanning(): Set<string> {
  globalForScanning.stylelocalScanning ??= new Set()
  return globalForScanning.stylelocalScanning
}

export function newId(): string {
  return randomUUID().replace(/-/g, '')
}

/** Move a finished generated image into the private gallery and record its recipe. */
export async function saveLook(
  item: GeneratedItem,
  job: { vibe: string; city: string; items: GeneratedItem[]; source_gallery_id?: string; photo?: string | null },
): Promise<GeneratedItem> {
  const name = item.image.split('/').pop() as string
  const source = path.join(GENERATED, name)
  const target = path.join(GALLERY, name)
  await rename(source, target)
  const lookId = path.basename(name, '.png')
  try {
    let parentId = job.source_gallery_id ?? null
    if (!parentId && item.parent !== null) {
      parentId = job.items.find((look) => look.id === item.parent)?.gallery_id ?? null
    }
    insertLook({
      id: lookId,
      created: Date.now() / 1000,
      title: item.title,
      stage: item.stage,
      parentId,
      vibe: job.vibe,
      city: job.city,
      parts: item.parts,
      prompt: item.prompt,
    })
    markDescriptionPending(lookId)
    item.parent_id = parentId
  } catch (error) {
    await rename(target, source)
    throw error
  }
  item.gallery_id = lookId
  item.image = '/gallery/' + name
  await makeThumbnail(target)
  scheduleLookDescription(lookId)
  // Optional and opt-in; returns immediately when the owner has not switched it on.
  scheduleFigureCheck(lookId, job.photo)
  return item
}

/** Analyse only a newly generated look; deletion waits for an active analysis. */
export async function describeSavedLook(lookId: string): Promise<void> {
  const imageFile = path.join(GALLERY, lookId + '.png')
  const ready = await locks().scan.run(() => {
    const saved = savedLook(lookId)
    if (!saved || !existsSync(imageFile) || saved.description_status !== 'pending') return null
    scanning().add(lookId)
    return saved
  })
  if (!ready) return
  try {
    storeDescription(lookId, await analyzeLookDescription(imageFile, ready.parts))
  } catch (error) {
    markDescriptionFailed(lookId)
    recordError('Saved look description', error)
  } finally {
    await locks().scan.run(() => {
      scanning().delete(lookId)
    })
  }
}

/**
 * Single-worker description queue: it must never block image editing or saving,
 * mirroring the original one-thread pool.
 */
const globalForQueue = globalThis as unknown as { stylelocalDescriptionQueue?: Promise<void> }

export function scheduleLookDescription(lookId: string) {
  const previous = globalForQueue.stylelocalDescriptionQueue ?? Promise.resolve()
  globalForQueue.stylelocalDescriptionQueue = previous
    .catch(() => undefined)
    .then(() => describeSavedLook(lookId))
    .catch((error: unknown) => {
      recordError('Description queue', error)
    })
}

export async function deleteSaved(lookId: string): Promise<boolean> {
  // Read the cut-outs before the cascade removes their rows.
  const { itemsForLook } = await import('./db')
  const cutouts = itemsForLook(lookId).map((row) => row.id)
  const found = deleteLookRow(lookId)
  if (found) {
    for (const id of cutouts) {
      await unlink(path.join(ITEMS, id + '.png')).catch(() => undefined)
      await unlink(path.join(ITEM_THUMBS, id + '.webp')).catch(() => undefined)
    }
    await Promise.all([
      unlink(path.join(GALLERY, lookId + '.png')).catch(() => undefined),
      unlink(path.join(THUMBS, lookId + '.webp')).catch(() => undefined),
    ])
  }
  return found
}


