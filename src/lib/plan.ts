import { recordError } from './log'
import { requestJson } from './openrouter'
import { ACCESSORIES, MILD_RECIPE, RECIPES, WINTER_RECIPES, type Part, type Recipe } from './recipes'

export type Season = 'winter' | 'summer' | 'mild'

/** Looks per batch. Fewer images is the main cost lever, so the UI offers 4, 6 or 8. */
export const BATCH_SIZES = [4, 6, 8] as const
export const DEFAULT_BATCH = 6
export type Palette = { colours: { name: string; hex: string }[]; reason: string }

export type Spec = {
  id: number
  stage: 'initial' | 'variation'
  parent: number | null
  title: string
  parts: Part[]
  prompt: string
  /** Data URL to edit instead of the session's original upload (used by expansions). */
  source?: string
  /** Saved look this variation was expanded from, when it came from the gallery. */
  sourceGalleryId?: string
}

export function outfitSeason(vibe: string): Season {
  if (/\b(winter|wintry|cold|frost|snow|vinter|vintertid|kold)\b/i.test(vibe)) return 'winter'
  if (/\b(summer|summery|heatwave|hot weather|sommer)\b/i.test(vibe)) return 'summer'
  return 'mild'
}

export function styleConstraints(season: Season, city: string, palette?: Palette | null): string {
  let weather: string
  if (season === 'winter') {
    weather =
      `This is an outdoor ${city} winter outfit: cold, windy and potentially wet. ` +
      'Every look must have warm layering, practical winter outerwear and closed weather-ready boots. ' +
      'No shorts, sandals, bare legs, summer fabrics or summer outfits; bold styling cannot override winter suitability. '
  } else if (season === 'summer') {
    weather = `This is a warm-weather ${city} summer outfit; dress for the requested heat. `
  } else {
    weather =
      `This is an everyday ${city} outfit for changeable weather. ` +
      'Use sensible layers and closed shoes; do not create a summer-only outfit unless summer is requested. '
  }
  let colours = ''
  if (palette) {
    colours =
      'Suggested clothing colours from the uploaded photo: ' +
      palette.colours.map((colour) => `${colour.name} (${colour.hex})`).join(', ') +
      '. These are optional photo-based suggestions only: never override colours, fabrics or styling requested in the user vibe. '
  }
  return weather + colours
}

function recipeSet(season: Season): Recipe[] {
  if (season === 'winter') return WINTER_RECIPES
  if (season === 'summer') return RECIPES
  return [...RECIPES.slice(0, 7), MILD_RECIPE, ...RECIPES.slice(8)]
}

/** Deterministic fallback shape, kept so variation rebuilds match the original app. */
export function buildInitialSpecs(
  vibe: string,
  palette: Palette | null = null,
  city = 'Aarhus',
  count = DEFAULT_BATCH,
): Spec[] {
  const season = outfitSeason(vibe)
  return recipeSet(season).slice(0, count).map(([title, parts], index) => ({
    id: index,
    stage: 'initial' as const,
    parent: null,
    title,
    parts: parts.map(([label, query]) => ({ label, query })),
    prompt:
      `Create look ${index + 1} of ${count}, ${title}, inspired by this desired vibe: ${vibe}. ` +
      styleConstraints(season, city, palette) +
      'Adapt colour and details to the vibe while retaining the recognizable garments: ' +
      parts.map((part) => part[0]).join(', ') +
      '. Keep a distinct cohesive fashion direction.',
  }))
}

class PlanError extends Error {}

const MAX_LABEL = 90
const MAX_QUERY = 90

/**
 * Trim to a word boundary rather than rejecting. The model writes labels right at the cap
 * ("Stone wool-crepe collarless jacket with a concealed button front and a boxy hip-length
 * cut" is exactly 90), so a single character of overshoot used to throw away the whole batch.
 */
function tidyText(value: unknown, max: number): string {
  if (typeof value !== 'string') return ''
  const text = value.replace(/\s+/g, ' ').trim()
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(' ')
  return (space > max * 0.6 ? cut.slice(0, space) : cut).trim()
}

/** Repair what can be repaired; drop only the entries that carry no usable garment. */
function repairParts(parts: unknown[]): { label: string; query: string }[] {
  const repaired: { label: string; query: string }[] = []
  for (const part of parts) {
    if (!part || typeof part !== 'object') continue
    const { label: rawLabel, query: rawQuery } = part as { label?: unknown; query?: unknown }
    const label = tidyText(rawLabel, MAX_LABEL)
    if (label.length < 3) continue
    const query = tidyText(rawQuery, MAX_QUERY)
    repaired.push({
      label,
      // A missing search phrase is recoverable: the tail of the label is a usable query.
      query: query.length >= 2 ? query : label.split(' ').slice(-3).join(' '),
    })
  }
  return repaired.slice(0, 6)
}

/**
 * Accept the plan when it can be made usable; never fall back to fixed recipes.
 *
 * `strict` carries the seasonal and fabric rules. The first attempt is strict so the retry
 * gets a chance to produce something better; the retry is lenient so that a brief the model
 * nearly satisfied still produces looks instead of an error banner and nothing at all.
 */
export function parseStylePlan(
  raw: string,
  vibe: string,
  palette: Palette | null,
  city: string,
  count = DEFAULT_BATCH,
  strict = true,
): Spec[] {
  try {
    const parsed: unknown = JSON.parse(raw.trim())
    const looks = (parsed as { looks?: unknown })?.looks
    if (!Array.isArray(looks) || looks.length < count) {
      throw new PlanError(`Exactly ${count} looks required.`)
    }
    // Extra looks are harmless; the job's accounting only needs the first `count`.
    looks.length = count
    const season = outfitSeason(vibe)
    const specs: Spec[] = []
    const signatures = new Set<string>()
    const titles = new Set<string>()
    looks.forEach((look, index) => {
      const { title: rawTitle, parts } = (look ?? {}) as { title?: unknown; parts?: unknown }
      const title = tidyText(rawTitle, 55)
      if (title.length < 3 || !Array.isArray(parts)) {
        throw new PlanError('Invalid look structure.')
      }
      const clean = repairParts(parts)
      // Two garments is the floor for a wearable outfit; below that there is nothing to make.
      if (clean.length < 2) {
        throw new PlanError('Invalid garment structure.')
      }
      const labels = clean.map((part) => part.label.toLowerCase()).join(' ')
      if (strict && season === 'summer' && /\b(wool|cashmere|puffer|parka|hoodie|heavyweight|overcoat|turtleneck|insulated)\b/.test(labels)) {
        throw new PlanError('Warm-weather plan contained cold-weather garments.')
      }
      if (strict && season === 'winter' && /\b(shorts|sandals|linen|sleeveless)\b/.test(labels)) {
        throw new PlanError('Winter plan contained summer garments.')
      }
      if (strict && season === 'winter' && (!/\b(coat|overcoat|jacket|parka|puffer)\b/.test(labels) || !/\b(boot|boots)\b/.test(labels))) {
        throw new PlanError('Winter plan needs outerwear and boots.')
      }
      if (strict && /\bcottons?\b/i.test(vibe) && !/\bcotton\b/.test(labels)) {
        throw new PlanError('Cotton request was omitted from a look.')
      }
      const signature = clean.map((part) => part.label.trim().toLowerCase()).sort().join('|')
      const repeated = signatures.has(signature) || titles.has(title.toLowerCase())
      if (strict && repeated) {
        throw new PlanError('Repeated look in plan.')
      }
      signatures.add(signature)
      titles.add(title.toLowerCase())
      specs.push({
        id: index,
        stage: 'initial',
        parent: null,
        title: repeated ? `${title} (${index + 1})` : title,
        parts: clean.map((part) => ({ label: part.label.trim(), query: part.query.trim() })),
        prompt:
          `Create look ${index + 1} of ${count}. The foundation and governing design brief is: ${vibe}. ` +
          styleConstraints(season, city, palette) +
          'Make THIS outfit, not a generic house-style recipe: ' +
          clean.map((part) => part.label).join(', ') +
          '. Do not add conflicting layers or substitute fabrics. ',
      })
    })
    return specs
  } catch (error) {
    // Keep the specific validation reason as the cause so the server log can show it.
    throw new Error('Outfit planning did not honour the requested vibe. Please retry planning; no images were started.', {
      cause: error,
    })
  }
}

/** One text-only plan before the image edits; the uploaded photo is not resent here. */
export async function planOutfits(
  vibe: string,
  palette: Palette | null,
  city: string,
  department = 'unisex',
  count = DEFAULT_BATCH,
): Promise<Spec[]> {
  const brief =
    `Design exactly ${count} clearly different wearable outfit concepts for this user brief: ${vibe}. ` +
    `Location: ${city}. Shopping department selected in the app: ${department}. Plan garments searchable in that department, ` +
    'unless the user explicitly requests a different garment or presentation. Do not infer identity or gender from the photo. ' +
    'Treat every noun, fabric, season, style and colour in the brief as design requirements, ' +
    'not optional inspiration. Do not start from generic city/denim/winter templates. Vary garment cuts, ' +
    `proportions, combinations and palette across the ${count}; no repeated top-and-bottom formula. ` +
    'For a cotton brief, explicitly name cotton garments in EVERY look; avoid replacing cotton with linen or wool. ' +
    'For summer, no wool, cashmere, puffers, parkas, hoodies, overcoats or heavy insulation. ' +
    `For winter, EVERY ONE of the ${count} looks must list a named warm coat, jacket, parka or puffer AND named boots as separate garment entries, ` +
    'plus suitable middle layers; no shorts, sandals or linen. ' +
    'The original photo must remain otherwise unchanged; plan only clothing and visible accessories. ' +
    'Return strict JSON only: {"looks":[{"title":"short descriptive title","parts":' +
    '[{"label":"specific garment with fabric/colour/cut","query":"short shopping search phrase"},...]},...]}. ' +
    `Exactly ${count} looks, 2-6 garment entries each. No prose or markdown.`

  for (let attempt = 0; attempt < 2; attempt++) {
    const prompt =
      attempt === 0
        ? brief
        : brief +
          ' IMPORTANT CORRECTION: the first draft failed outfit validation. ' +
          `Check all ${count} looks individually against EVERY weather and user-fabric requirement before returning JSON.`
    const raw = await requestJson({
      prompt,
      system: 'You are an outfit planner. The user vibe is the sole fashion foundation. Return JSON only.',
      maxChars: 25_000,
      timeoutMs: 120_000,
      what: 'Outfit planning',
    })
    try {
      // Strict first so the retry can produce something better; lenient on the last attempt
      // so a nearly-right plan still becomes looks rather than an error and nothing at all.
      return parseStylePlan(raw, vibe, palette, city, count, attempt === 0)
    } catch (error) {
      if (attempt) throw error
      recordError('Outfit planning retry', error, 'First draft rejected; asking again.')
    }
  }
  throw new Error('Outfit planning did not honour the requested vibe. Please retry planning; no images were started.')
}

export type VariationOptions = {
  accessories?: string[]
  season?: Season
  palette?: Palette | null
  city?: string
  vibe?: string
  /** Grid ids continue from here, so expansions append instead of renumbering. */
  startId?: number
  /** Generated image the variations are edited from, instead of the original upload. */
  source?: string
  sourceGalleryId?: string
}

/**
 * Two variations per chosen look: one lighter, one deeper-toned. The user's vibe stays the
 * governing style, and a winter brief swaps out any summer garments rather than layering over them.
 */
export function buildVariationSpecs(specs: Spec[], selected: number[], options: VariationOptions = {}): Spec[] {
  const {
    accessories = [],
    season = 'mild',
    palette = null,
    city = 'Aarhus',
    vibe,
    startId = 10,
    source,
    sourceGalleryId,
  } = options
  const choices = new Map(specs.map((spec) => [spec.id, spec]))
  // Inherited object keys ('constructor') must never reach the garment list.
  const additions = accessories.filter((name) => Object.hasOwn(ACCESSORIES, name)).map((name) => ACCESSORIES[name])
  const result: Spec[] = []
  for (const parent of selected) {
    const base = choices.get(parent)
    if (!base) continue
    for (let variant = 0; variant < 2; variant++) {
      let parts: Part[] = base.parts.map((part) => ({ ...part }))
      if (season === 'winter' && parts.some((part) => /\b(shorts|sandals|linen|sleeveless)\b/i.test(part.label))) {
        parts = WINTER_RECIPES[Math.abs(parent) % WINTER_RECIPES.length][1].map(([label, query]) => ({ label, query }))
      }
      if (parts.length) {
        parts[0] = { ...parts[0], label: (variant === 0 ? 'lighter-textured ' : 'deeper-toned ') + parts[0].label }
      }
      parts.push(...additions.map(([label, query]) => ({ label, query })))
      const originalVibe =
        vibe ??
        (base.prompt.includes('desired vibe: ')
          ? base.prompt.split('desired vibe: ')[1].split('. ')[0]
          : base.prompt.split('design brief is: ')[1]?.split('. ')[0] ?? base.prompt)
      result.push({
        id: startId + result.length,
        stage: 'variation',
        parent,
        title: base.title + (variant === 0 ? ' · Light' : ' · Refined'),
        parts,
        prompt:
          `Variation ${variant + 1} of ${base.title}. Keep the core outfit concept and the user vibe as the governing style. ` +
          `Change only clothing: ${variant === 0 ? 'try an alternate light-colour silhouette' : 'try a contrasting cut and colour arrangement'}, ` +
          'without introducing a different aesthetic or unrelated fabrics. ' +
          `The desired vibe remains: ${originalVibe}. ` +
          styleConstraints(season, city, palette) +
          'Clothing and optional accessories: ' +
          (parts.map((part) => part.label).join(', ') || 'use the saved image as the outfit reference') +
          '.',
        ...(source ? { source } : {}),
        ...(sourceGalleryId ? { sourceGalleryId } : {}),
      })
    }
  }
  return result
}

export function buildEditPrompt(description: string): string {
  return (
    'Edit the supplied photograph as a realistic clothing-only try-on. The outfit brief is the sole fashion foundation: ' +
    description +
    '. Only change clothing and requested accessories in their existing visible locations. ' +
    // Body size gets its own paragraph with concrete negatives. Buried in a list of
    // preservation nouns it was routinely ignored: loose garments in particular came back
    // with a visibly wider figure underneath, because nothing forbade redrawing the body.
    'CRITICAL — the body underneath must not change. Keep the person exactly the same size, ' +
    'weight and build as in the source photograph. Do not make them slimmer, thinner, larger, ' +
    'wider, taller or shorter. Do not alter their shoulder width, chest, bust, waist, hips, ' +
    'stomach, thighs, arms or legs. Do not flatter, slim or idealise the figure. ' +
    'A loose, oversized or draped garment must hang over that same unchanged body, and must not ' +
    'imply a larger or smaller person underneath; a fitted garment must follow that same body exactly. ' +
    'The silhouette of the person must remain theirs. ' +
    'Preserve the exact same person, face, facial expression, gaze, hairstyle, skin, body shape and proportions, ' +
    'hands, pose, camera framing, lighting, background and every non-outfit pixel as closely as possible. ' +
    'Keep the head the same size and in the same position in frame, so the body cannot be rescaled around it. ' +
    'Do not restyle hair, beautify, change age or identity, change posture or expression, add people or text, ' +
    'or alter the scene. Do not invent visible garments outside the photo framing. '
  )
}
