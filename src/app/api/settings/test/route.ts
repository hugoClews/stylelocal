import { assertLocal, errorResponse, json, providerResponse, readJsonBody } from '@/lib/guard'
import { checkKey } from '@/lib/openrouter'
import { loadSettings, validateFalKey, validateKey } from '@/lib/settings'
import { checkFalKey } from '@/lib/fal'

export const dynamic = 'force-dynamic'

/** Confirm a key works against OpenRouter without paying for a generation. */
export async function POST(request: Request) {
  try {
    assertLocal(request, true)
    const body = await readJsonBody(request, 20_000)
    const settings = loadSettings()
    // Probe fal when the request names it, or when fal is the configured image provider.
    const wantsFal = body.provider === 'fal' || (body.provider === undefined && settings.imageProvider === 'fal')
    if (wantsFal) {
      const falCandidate =
        typeof body.falKey === 'string' && body.falKey.trim() ? validateFalKey(body.falKey) : settings.falKey
      if (!falCandidate) return json({ error: 'Add a fal API key first.' }, 400)
      try {
        const info = await checkFalKey(falCandidate)
        return json({ ok: true, label: 'fal · ' + info.model, limit_remaining: null })
      } catch (error) {
        return providerResponse(error)
      }
    }
    const candidate = typeof body.openrouterKey === 'string' && body.openrouterKey.trim()
      ? validateKey(body.openrouterKey)
      : settings.openrouterKey
    if (!candidate) {
      return json({ error: 'Add an OpenRouter API key first.' }, 400)
    }
    try {
      const info = await checkKey(candidate)
      return json({ ok: true, label: info.label, limit_remaining: info.limitRemaining })
    } catch (error) {
      return providerResponse(error)
    }
  } catch (error) {
    if (error instanceof Error && /OpenRouter key|fal key/.test(error.message)) {
      return json({ error: error.message }, 400)
    }
    return errorResponse(error)
  }
}
