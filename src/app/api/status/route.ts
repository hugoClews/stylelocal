import { assertLocal, errorResponse, json } from '@/lib/guard'
import { activeImageModel, loadSettings, perImageCost } from '@/lib/settings'
import { BATCH_SIZES, DEFAULT_BATCH } from '@/lib/plan'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    assertLocal(request)
    const settings = loadSettings()
    return json({
      ready: Boolean(settings.openrouterKey) && (settings.imageProvider !== 'fal' || Boolean(settings.falKey)),
      image_model: activeImageModel(settings),
      vision_model: settings.visionModel,
      image_provider: settings.imageProvider,
      image_cost_usd: perImageCost(activeImageModel(settings)),
      batch_sizes: BATCH_SIZES,
      default_batch: DEFAULT_BATCH,
    })
  } catch (error) {
    return errorResponse(error)
  }
}
