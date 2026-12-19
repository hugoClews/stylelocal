import { unlink } from 'node:fs/promises'
import path from 'node:path'
import type { NextResponse } from 'next/server'
import { assertLocal, BusyError, errorResponse, json, NotFoundError, readJsonBody } from '@/lib/guard'
import { savedLook } from '@/lib/db'
import { expandIntoJob, ExpansionBusyError } from '@/lib/expansion'
import { isBatchRunning, jobPublic, jobs, runImages, runInitial, type Job } from '@/lib/jobs'
import { locks } from '@/lib/mutex'
import { GENERATED, ID_PATTERN } from '@/lib/paths'
import { InputError } from '@/lib/photo'

export const dynamic = 'force-dynamic'
export const maxDuration = 0

const ACTIONS = ['expand', 'delete', 'retry']

/** What the locked decision produced: a reply now, plus any work to start after unlocking. */
type Outcome = {
  response: NextResponse
  staged?: string[]
  restart?: Job
  resume?: Job
}

export async function POST(request: Request, context: { params: Promise<{ job: string; action: string }> }) {
  try {
    assertLocal(request, true)
    const { job: jobId, action } = await context.params
    if (!ID_PATTERN.test(jobId) || !ACTIONS.includes(action)) throw new NotFoundError('Not found')
    const body = await readJsonBody(request, 10_000_000)

    // Expanding one look appends two variations to this same session's grid.
    if (action === 'expand') {
      const galleryId = body.gallery_id
      if (typeof galleryId !== 'string' || !ID_PATTERN.test(galleryId)) {
        throw new InputError('Choose a finished look to expand.')
      }
      const saved = savedLook(galleryId)
      if (!saved) throw new NotFoundError('Saved look not found.')
      try {
        const job = await expandIntoJob(jobId, saved, body)
        if (!job) throw new NotFoundError('Session expired or server restarted.')
        return json(jobPublic(job))
      } catch (error) {
        if (error instanceof ExpansionBusyError) return json({ error: error.message }, 429)
        throw error
      }
    }

    const outcome = await locks().jobs.run((): Outcome => {
      const job = jobs().get(jobId)
      if (!job) throw new NotFoundError('Session expired or server restarted.')

      if (action === 'delete') {
        job.cancelled = true
        job.photo = null
        const staged = job.items
          .filter((item) => item.image.startsWith('/generated/'))
          .map((item) => item.image.split('/').pop() as string)
        jobs().delete(jobId)
        return { response: json({ deleted: true }), staged }
      }

      // retry
      if (isBatchRunning(job)) {
        throw new BusyError('Another batch is running. Please wait until it finishes.')
      }
      if (job.phase !== 'error' || !job.photo) throw new InputError('This batch cannot be retried.')
      if (job.mode !== 'gallery' && !job.pending.length) {
        job.phase = 'analyzing'
        job.error = null
        return { response: json(jobPublic(job)), restart: job }
      }
      job.phase = 'generating'
      job.error = null
      return { response: json(jobPublic(job)), resume: job }
    })

    for (const name of outcome.staged ?? []) {
      await unlink(path.join(GENERATED, name)).catch(() => undefined)
    }
    if (outcome.restart) void runInitial(outcome.restart)
    if (outcome.resume) void runImages(outcome.resume, 'ready')
    return outcome.response
  } catch (error) {
    return errorResponse(error)
  }
}
