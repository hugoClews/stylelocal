import { assertLocal, errorResponse, json } from '@/lib/guard'
import { clearErrors, recentErrors } from '@/lib/log'

export const dynamic = 'force-dynamic'
export const maxDuration = 0

/** Recent failures, newest first. Loopback-only, like every other route here. */
export async function GET(request: Request) {
  try {
    assertLocal(request)
    const url = new URL(request.url)
    const asked = Number(url.searchParams.get('limit') ?? '50')
    const limit = Number.isFinite(asked) ? Math.min(Math.max(Math.trunc(asked), 1), 200) : 50
    return json({ errors: recentErrors(limit) })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function DELETE(request: Request) {
  try {
    assertLocal(request, true)
    clearErrors()
    return json({ cleared: true })
  } catch (error) {
    return errorResponse(error)
  }
}
