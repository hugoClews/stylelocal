import { assertLocal, errorResponse, json } from '@/lib/guard'
import { clearRequests, recentRequests } from '@/lib/log'

export const dynamic = 'force-dynamic'
export const maxDuration = 0

/** Every provider call, newest first. Loopback-only, like every other route here. */
export async function GET(request: Request) {
  try {
    assertLocal(request)
    const asked = Number(new URL(request.url).searchParams.get('limit') ?? '200')
    const limit = Number.isFinite(asked) ? Math.min(Math.max(Math.trunc(asked), 1), 1000) : 200
    return json({ requests: recentRequests(limit) })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function DELETE(request: Request) {
  try {
    assertLocal(request, true)
    clearRequests()
    return json({ cleared: true })
  } catch (error) {
    return errorResponse(error)
  }
}
