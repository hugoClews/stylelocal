import { assertLocal, errorResponse, json, readJsonBody } from '@/lib/guard'
import { InputError } from '@/lib/photo'
import {
  DEFAULT_FAL_MODEL,
  FAL_MODELS,
  DEFAULT_IMAGE_MODEL,
  DEFAULT_VISION_MODEL,
  IMAGE_PROVIDERS,
  validateFalKey,
  loadSettings,
  maskKey,
  saveSettings,
  validateKey,
  validateModel,
  type StoredSettings,
} from '@/lib/settings'

export const dynamic = 'force-dynamic'

export async function GET(request: Request) {
  try {
    assertLocal(request)
    const settings = loadSettings()
    return json({
      key_set: Boolean(settings.openrouterKey),
      key_preview: maskKey(settings.openrouterKey),
      key_source: settings.keySource,
      image_model: settings.imageModel,
      vision_model: settings.visionModel,
      image_provider: settings.imageProvider,
      fal_key_set: Boolean(settings.falKey),
      fal_key_preview: maskKey(settings.falKey),
      fal_key_source: settings.falKeySource,
      fal_model: settings.falModel,
      figure_check: settings.figureCheck,
      fal_models: FAL_MODELS,
      defaults: {
        image_model: DEFAULT_IMAGE_MODEL,
        vision_model: DEFAULT_VISION_MODEL,
        fal_model: DEFAULT_FAL_MODEL,
      },
    })
  } catch (error) {
    return errorResponse(error)
  }
}

export async function POST(request: Request) {
  try {
    assertLocal(request, true)
    const body = await readJsonBody(request, 20_000)
    const update: StoredSettings = {}

    if ('openrouterKey' in body) {
      const key = body.openrouterKey
      if (key === null || key === '') {
        update.openrouterKey = ''
      } else if (typeof key === 'string') {
        update.openrouterKey = validateKey(key)
      } else {
        throw new InputError('Enter your OpenRouter key as text.')
      }
    }
    if ('imageModel' in body) {
      if (typeof body.imageModel !== 'string') throw new InputError('Enter an image model as text.')
      update.imageModel = validateModel(body.imageModel, 'image model')
    }
    if ('visionModel' in body) {
      if (typeof body.visionModel !== 'string') throw new InputError('Enter a vision model as text.')
      update.visionModel = validateModel(body.visionModel, 'vision model')
    }
    if ('falKey' in body) {
      const key = body.falKey
      if (key === null || key === '') {
        update.falKey = ''
      } else if (typeof key === 'string') {
        update.falKey = validateFalKey(key)
      } else {
        throw new InputError('Enter your fal key as text.')
      }
    }
    if ('falModel' in body) {
      if (typeof body.falModel !== 'string') throw new InputError('Enter a fal model as text.')
      update.falModel = validateModel(body.falModel, 'fal model')
    }
    if ('figureCheck' in body) {
      if (typeof body.figureCheck !== 'boolean') throw new InputError('Set the body-match check as true or false.')
      update.figureCheck = body.figureCheck
    }
    if ('imageProvider' in body) {
      if (typeof body.imageProvider !== 'string' || !IMAGE_PROVIDERS.includes(body.imageProvider as never)) {
        throw new InputError('Choose either OpenRouter or fal for image generation.')
      }
      update.imageProvider = body.imageProvider as (typeof IMAGE_PROVIDERS)[number]
    }
    if (!Object.keys(update).length) throw new InputError('Nothing to update.')

    saveSettings(update)
    const settings = loadSettings()
    return json({
      saved: true,
      key_set: Boolean(settings.openrouterKey),
      key_preview: maskKey(settings.openrouterKey),
      key_source: settings.keySource,
      image_model: settings.imageModel,
      vision_model: settings.visionModel,
      image_provider: settings.imageProvider,
      fal_key_set: Boolean(settings.falKey),
      fal_key_preview: maskKey(settings.falKey),
      fal_key_source: settings.falKeySource,
      fal_model: settings.falModel,
      figure_check: settings.figureCheck,
    })
  } catch (error) {
    if (error instanceof Error && /OpenRouter key|fal key|valid .* model|Nothing to update|as text|OpenRouter or fal|body-match check/.test(error.message)) {
      return json({ error: error.message }, 400)
    }
    return errorResponse(error)
  }
}
