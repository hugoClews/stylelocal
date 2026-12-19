import { assertLocal, errorResponse, json, NotFoundError } from '@/lib/guard'
import { jobPublic, jobs } from '@/lib/jobs'
import { ID_PATTERN } from '@/lib/paths'

export const dynamic = 'force-dynamic'

export async function GET(request: Request, context: { params: Promise<{ job: string }> }) {
  try {
    assertLocal(request)
    const { job: jobId } = await context.params
    if (!ID_PATTERN.test(jobId)) throw new NotFoundError('Not found')
    const job = jobs().get(jobId)
    if (!job) throw new NotFoundError('Session expired or server restarted.')
    return json(jobPublic(job))
  } catch (error) {
    return errorResponse(error)
  }
}
