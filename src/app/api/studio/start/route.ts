import { assertLocal, errorResponse, json, readJsonBody, BusyError } from '@/lib/guard'
import { InputError, preparePhoto } from '@/lib/photo'
import { isBatchRunning, jobs, runInitial, type Job } from '@/lib/jobs'
import { locks } from '@/lib/mutex'
import { newId } from '@/lib/gallery'
import { requireKey } from '@/lib/settings'
import { BATCH_SIZES, DEFAULT_BATCH } from '@/lib/plan'
import { moderateVibe } from '@/lib/moderation'

export const dynamic = 'force-dynamic'
export const maxDuration = 0

export async function POST(request: Request) {
  try {
    assertLocal(request, true)
    const body = await readJsonBody(request, 10_000_000)
    const vibe = body.vibe
    const city = (body.city as string | undefined) ?? 'Aarhus'
    const department = (body.department as string | undefined) ?? 'mens'
    const count = body.count === undefined ? DEFAULT_BATCH : body.count
    if (!BATCH_SIZES.includes(count as (typeof BATCH_SIZES)[number])) {
      throw new InputError(`Choose ${BATCH_SIZES.join(', ')} looks for this batch.`)
    }
    if (body.consent !== true) throw new InputError('Photo-processing consent is required.')
    if (
      typeof vibe !== 'string' || vibe.trim().length < 2 || vibe.trim().length > 160 ||
      !['Aarhus', 'Copenhagen'].includes(city) ||
      !['mens', 'womens', 'unisex'].includes(department)
    ) {
      throw new InputError('Enter a vibe (2–160 characters), city and shopping department.')
    }
    requireKey()

    // Safety check before anything is spent or sent. A brief that cannot be generated as
    // written is not silently altered: the owner is shown a compliant rewrite and the batch
    // starts only once they send that rewrite back as `vibe`.
    const verdict = moderateVibe(vibe)
    if (verdict.kind === 'refuse') throw new InputError(verdict.reason)
    if (verdict.kind === 'rewrite') {
      return json({
        needs_approval: true,
        original: verdict.original,
        proposed: verdict.proposed,
        reason: verdict.reason,
      })
    }
    const approved = verdict.vibe

    const photo = await preparePhoto(body.photo)

    const job = await locks().jobs.run((): Job => {
      if (isBatchRunning()) {
        throw new BusyError('Another batch is running. Please wait until it finishes.')
      }
      const created: Job = {
        id: newId(),
        created: Date.now() / 1000,
        city,
        department,
        vibe: approved,
        photo,
        items: [],
        pending: [],
        phase: 'analyzing',
        total: count as number,
        count: count as number,
        error: null,
        cancelled: false,
        palette: null,
        mode: 'studio',
      }
      jobs().set(created.id, created)
      return created
    })
    // Background batch: the browser polls /api/studio/<id> for progress.
    void runInitial(job)
    return json({ job: job.id, phase: 'analyzing' })
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('Add your OpenRouter API key')) {
      return json({ error: error.message }, 400)
    }
    return errorResponse(error)
  }
}
