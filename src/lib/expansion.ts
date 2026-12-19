import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { SavedLook } from './db'
import { newId } from './gallery'
import { isBatchRunning, jobs, runImages, type Job } from './jobs'
import { locks } from './mutex'
import { GALLERY } from './paths'
import { InputError, preparePhoto } from './photo'
import { buildVariationSpecs, outfitSeason, styleConstraints, type Spec } from './plan'
import { ACCESSORIES } from './recipes'

export class ExpansionBusyError extends Error {}

/**
 * Try a hand-assembled combination of cut-out garments on one saved look.
 * Produces a single image rather than a pair: the combination is the subject,
 * so there is nothing to vary.
 */
export async function combineIntoJob(
  saved: SavedLook,
  labels: string[],
  request: ExpansionRequest,
): Promise<Job> {
  const { vibe } = validateExpansion(request, saved.vibe)
  const photo = await sourceImage(saved)
  const season = outfitSeason(vibe)

  const spec: Spec = {
    id: 0,
    stage: 'variation',
    parent: null,
    title: 'Combination · ' + labels.slice(0, 2).join(' + ') + (labels.length > 2 ? ' +' + (labels.length - 2) : ''),
    parts: labels.map((label) => ({ label, query: label })),
    prompt:
      'Dress the person in this exact combination of garments, replacing what they are wearing: ' +
      labels.join(', ') +
      '. Use only these garments; do not add any other visible clothing. ' +
      `The desired vibe remains: ${vibe}. ` +
      styleConstraints(season, saved.city, null),
    source: photo,
    sourceGalleryId: saved.id,
  }

  const job = await locks().jobs.run((): Job => {
    if (isBatchRunning()) {
      throw new ExpansionBusyError('Another batch is running. Please wait until it finishes.')
    }
    const created: Job = {
      id: newId(),
      created: Date.now() / 1000,
      city: saved.city,
      vibe,
      photo,
      items: [],
      pending: [spec],
      phase: 'generating',
      total: 1,
      error: null,
      cancelled: false,
      mode: 'gallery',
      source_gallery_id: saved.id,
      count: 1,
    }
    jobs().set(created.id, created)
    return created
  })
  void runImages(job, 'ready')
  return job
}

export type ExpansionRequest = { vibe?: unknown; accessories?: unknown; consent?: unknown }

/** Shared validation so in-session and saved-gallery expansions cannot drift apart. */
export function validateExpansion(body: ExpansionRequest, fallbackVibe: string) {
  const vibe = (body.vibe as string | undefined) ?? fallbackVibe
  const accessories = (body.accessories as unknown) ?? []
  if (
    body.consent !== true || typeof vibe !== 'string' ||
    vibe.trim().length < 2 || vibe.trim().length > 160 ||
    !Array.isArray(accessories) || accessories.length > 5 ||
    !accessories.every((value) => typeof value === 'string' && Object.hasOwn(ACCESSORIES, value))
  ) {
    throw new InputError('Enter a vibe, choose valid accessories and consent to re-editing this saved image.')
  }
  return { vibe: vibe.trim(), accessories: [...new Set(accessories as string[])] }
}

/** The saved generated image becomes the edit source — never the original upload. */
async function sourceImage(saved: SavedLook): Promise<string> {
  const imageFile = path.join(GALLERY, saved.id + '.png')
  if (!existsSync(imageFile)) throw new InputError('Saved image is missing.')
  return preparePhoto('data:image/png;base64,' + (await readFile(imageFile)).toString('base64'))
}

function baseSpec(saved: SavedLook, vibe: string, id: number): Spec {
  return {
    id,
    stage: 'initial',
    parent: null,
    title: saved.title,
    parts: saved.parts,
    prompt: 'desired vibe: ' + vibe + '. Adapt from the saved image.',
  }
}

/**
 * Append two variations of one saved look to a running session, so expansions land in the
 * same grid the owner is already looking at instead of a separate batch.
 */
export async function expandIntoJob(
  jobId: string,
  saved: SavedLook,
  request: ExpansionRequest,
): Promise<Job | null> {
  const existing = jobs().get(jobId)
  if (!existing) return null
  const { vibe, accessories } = validateExpansion(request, saved.vibe)
  const photo = await sourceImage(saved)

  return locks().jobs.run(() => {
    const job = jobs().get(jobId)
    if (!job) return null
    if (job.phase === 'analyzing' || job.phase === 'generating') {
      throw new ExpansionBusyError('Wait for the current images to finish before expanding a look.')
    }
    // The parent is the grid card being expanded, so the UI can group the lineage.
    const parent = job.items.find((item) => item.gallery_id === saved.id)
    const parentId = parent ? parent.id : -1
    const nextId = job.items.reduce((highest, item) => Math.max(highest, item.id), -1) + 1
    const specs = buildVariationSpecs([baseSpec(saved, vibe, parentId)], [parentId], {
      accessories,
      season: outfitSeason(vibe),
      palette: job.palette ?? null,
      city: saved.city,
      vibe,
      startId: nextId,
      source: photo,
      sourceGalleryId: saved.id,
    })
    job.pending = specs
    job.total = job.items.length + specs.length
    job.phase = 'generating'
    job.error = null
    job.vibe = vibe
    void runImages(job, 'ready')
    return job
  })
}

/** Expand a saved look with no session open: a standalone two-image batch. */
export async function expandAsNewJob(saved: SavedLook, request: ExpansionRequest): Promise<Job> {
  const { vibe, accessories } = validateExpansion(request, saved.vibe)
  const photo = await sourceImage(saved)

  const job = await locks().jobs.run((): Job => {
    if (isBatchRunning()) {
      throw new ExpansionBusyError('Another batch is running. Please wait until it finishes.')
    }
    const created: Job = {
      id: newId(),
      created: Date.now() / 1000,
      city: saved.city,
      vibe,
      photo,
      items: [],
      pending: buildVariationSpecs([baseSpec(saved, vibe, 0)], [0], {
        accessories,
        season: outfitSeason(vibe),
        city: saved.city,
        vibe,
        startId: 0,
        source: photo,
        sourceGalleryId: saved.id,
      }),
      phase: 'generating',
      total: 2,
      error: null,
      cancelled: false,
      mode: 'gallery',
      source_gallery_id: saved.id,
      count: 2,
    }
    jobs().set(created.id, created)
    return created
  })
  void runImages(job, 'ready')
  return job
}
