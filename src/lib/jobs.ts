import { chmodSync, existsSync } from 'node:fs'
import { open, readdir, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { GENERATED, ID_PATTERN, ensurePrivateDir } from './paths'
import { locks } from './mutex'
import { generateImageEdit } from './images'
import { ProviderRefusedError } from './openrouter'
import { buildEditPrompt, planOutfits, type Palette, type Spec } from './plan'
import { analyzePalette } from './vision'
import { newId, saveLook, type GeneratedItem } from './gallery'
import { recordError } from './log'

/**
 * One batch at a time, three live states. There is no selection funnel any more:
 * a finished batch sits in `ready` while the owner browses, expands or shops any look.
 */
export type Phase = 'analyzing' | 'generating' | 'ready' | 'error'

export type Job = {
  id: string
  created: number
  city: string
  department?: string
  vibe: string
  photo: string | null
  items: GeneratedItem[]
  pending: Spec[]
  phase: Phase
  total: number
  error: string | null
  cancelled: boolean
  palette?: Palette | null
  mode?: 'studio' | 'gallery'
  source_gallery_id?: string
  /** Looks requested per initial batch (4, 6 or 8). */
  count: number
  /** False when the provider refused: retrying cannot help until the cause is resolved. */
  retryable?: boolean
}

const ACTIVE_PHASES: Phase[] = ['analyzing', 'generating']

const globalForJobs = globalThis as unknown as { stylelocalJobs?: Map<string, Job> }

export function jobs(): Map<string, Job> {
  globalForJobs.stylelocalJobs ??= new Map()
  return globalForJobs.stylelocalJobs
}

export function isBatchRunning(except?: Job): boolean {
  for (const job of jobs().values()) {
    if (job !== except && ACTIVE_PHASES.includes(job.phase)) return true
  }
  return false
}

/** The browser never receives the prompt text or the in-memory original photo. */
export function jobPublic(job: Job) {
  return {
    job: job.id,
    phase: job.phase,
    done: job.items.length,
    total: job.total,
    mode: job.mode ?? 'studio',
    vibe: job.vibe,
    items: job.items.map((item) => ({
      id: item.id,
      stage: item.stage,
      parent: item.parent,
      title: item.title,
      parts: item.parts,
      image: item.image,
      gallery_id: item.gallery_id,
      parent_id: item.parent_id,
    })),
    error: job.error,
    city: job.city,
    department: job.department ?? 'mens',
    palette: job.palette ?? null,
    count: job.count,
    retryable: job.retryable !== false,
  }
}

/** One clothing-only edit, written to the private generated/ staging directory. */
async function generateOutfit(photo: string, description: string, title: string): Promise<string> {
  const data = await generateImageEdit(photo, buildEditPrompt(description), { kind: 'look', subject: title })
  ensurePrivateDir(GENERATED)
  const name = newId() + '.png'
  const file = path.join(GENERATED, name)
  const handle = await open(file, 'wx', 0o600)
  try {
    await handle.writeFile(data)
  } finally {
    await handle.close()
  }
  chmodSync(file, 0o600)
  return '/generated/' + name
}

/** At most two provider edits in flight at once, as in the original batch runner. */
async function mapLimited<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
  let cursor = 0
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const item = items[cursor++]
      await worker(item)
    }
  })
  await Promise.all(runners)
}

export async function runImages(job: Job, phase: Phase): Promise<void> {
  let failed = false
  let refusal: string | null = null
  const pending = [...job.pending]
  await mapLimited(pending, 2, async (item) => {
    try {
      const photo = await locks().jobs.run(() => (job.cancelled ? null : item.source ?? job.photo))
      if (!photo) return
      const url = await generateOutfit(photo, item.prompt, item.title)
      const saved = await locks().jobs.run(async () => {
        if (job.cancelled) {
          await unlink(path.join(GENERATED, url.split('/').pop() as string)).catch(() => undefined)
          return null
        }
        return saveLook({ ...item, image: url }, job)
      })
      if (!saved) return
      await locks().jobs.run(() => {
        job.items.push(saved)
        job.items.sort((a, b) => a.id - b.id)
        job.pending = job.pending.filter((row) => row.id !== item.id)
      })
    } catch (error) {
      failed = true
      if (error instanceof ProviderRefusedError) refusal ??= error.message
      recordError('Image edit', error)
    }
  })
  await locks().jobs.run(() => {
    if (job.cancelled) return
    job.phase = failed ? 'error' : phase
    job.retryable = !refusal
    job.error = failed ? (refusal ?? 'Some image edits failed. Retry the remaining looks.') : null
    if (job.mode === 'gallery' && !failed) job.photo = null
  })
}

export async function runInitial(job: Job): Promise<void> {
  try {
    const palette = job.palette ?? (await analyzePalette(job.photo as string))
    const stillRunning = await locks().jobs.run(() => {
      if (job.cancelled) return false
      job.palette = palette
      return true
    })
    if (!stillRunning) return
    const planned = await planOutfits(job.vibe, palette, job.city, job.department ?? 'mens', job.count)
    const ready = await locks().jobs.run(() => {
      if (job.cancelled) return false
      job.pending = planned
      job.phase = 'generating'
      return true
    })
    if (!ready) return
  } catch (error) {
    recordError('Photo analysis or outfit planning', error)
    await locks().jobs.run(() => {
      if (job.cancelled) return
      job.phase = 'error'
      job.retryable = !(error instanceof ProviderRefusedError)
      job.error =
        error instanceof ProviderRefusedError
          ? error.message
          : 'Photo colour analysis or vibe-based outfit planning failed. No outfits were started; retry planning.'
    })
    return
  }
  await runImages(job, 'ready')
}

/** Jobs (and their in-memory originals) expire after roughly two hours. */
export async function cleanup(): Promise<void> {
  const now = Date.now() / 1000
  const expired: Job[] = []
  await locks().jobs.run(() => {
    for (const [key, job] of [...jobs().entries()]) {
      if (now - job.created > 7200) {
        job.cancelled = true
        job.photo = null
        expired.push(job)
        jobs().delete(key)
      }
    }
  })
  for (const job of expired) {
    for (const item of job.items) {
      if (item.image.startsWith('/generated/')) {
        await unlink(path.join(GENERATED, item.image.split('/').pop() as string)).catch(() => undefined)
      }
    }
  }
  if (!existsSync(GENERATED)) return
  for (const name of await readdir(GENERATED)) {
    if (!name.endsWith('.png') || !ID_PATTERN.test(path.basename(name, '.png'))) continue
    const file = path.join(GENERATED, name)
    try {
      const info = await stat(file)
      if (now - info.mtimeMs / 1000 > 86_400) await unlink(file).catch(() => undefined)
    } catch {
      // A concurrent delete may have removed it.
    }
  }
}
