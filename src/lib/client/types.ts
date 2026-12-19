export type Part = { label: string; query?: string; colour_hex?: string; color_hex?: string }

export type Palette = { colours: { name: string; hex: string }[]; reason: string }

export type ScanRow = {
  index: number
  label?: string
  name: string | null
  hex: string | null
  status: 'estimated' | 'unknown'
}

export type LookDescription = {
  summary: string
  style: string
  items: { type: string; colour: string | null; material: string | null; fit: string | null; details: string | null }[]
}

export type Product = { name: string; price_kr: number; price_basis: string; url: string }

export type PricedPart = Part & {
  status?: 'listed' | 'unavailable'
  source?: string
  search_url?: string
  range_kr?: [number, number] | null
  products?: Product[]
}

export type Phase = 'start' | 'analyzing' | 'generating' | 'ready' | 'error'

export type LookItem = {
  id: number
  stage: string
  parent: number | null
  title: string
  parts: Part[]
  image: string
  gallery_id?: string
  parent_id?: string | null
  /** Present only on saved-gallery rows reused by the items dialog. */
  colour_scan?: ScanRow[] | null
  description?: LookDescription | null
}

export type ShoppingLook = {
  id: string
  title: string
  image: string
  items: PricedPart[]
  rough_total_kr: [number, number] | null
}

export type ShoppingState =
  | { status: 'idle' }
  | { status: 'pending' }
  | { status: 'ready'; look: ShoppingLook; checked_at: number }
  | { status: 'error'; error: string }

export type JobData = {
  job: string
  phase: Phase
  done: number
  total: number
  mode: 'studio' | 'gallery'
  vibe: string
  items: LookItem[]
  error: string | null
  city: string
  department: string
  palette: Palette | null
  count: number
  /** False when the provider refused; the UI then offers no retry. */
  retryable: boolean
}

export type GarmentItem = {
  id: string
  look_id: string
  part_index: number
  label: string
  query: string
  created: number
  status: 'pending' | 'ready' | 'error'
  look_title: string
  vibe: string
  city: string
  image: string
  thumbnail: string
}

export type SavedLook = {
  id: string
  created: number
  title: string
  stage: string
  parent_id: string | null
  vibe: string
  city: string
  parts: Part[]
  prompt: string
  colour_scan: ScanRow[] | null
  description: LookDescription | null
  description_status: string | null
  /** 'match' | 'drift', or null when the optional body-match check was off. */
  figure_verdict: string | null
  figure_note: string | null
  image: string
  thumbnail?: string
}

export type StatusInfo = {
  ready: boolean
  image_model: string
  vision_model: string
  image_provider: 'openrouter' | 'fal'
  /** Estimated OpenRouter cost per generated image, or null for an unpriced model. */
  image_cost_usd: number | null
  batch_sizes: number[]
  default_batch: number
}

/** A look as the items dialog sees it: either a generated item or a saved row. */
export type DialogLook = {
  title: string
  image: string
  gallery_id?: string
  parts?: Part[]
  items?: Part[]
  colour_scan?: ScanRow[] | null
  description?: LookDescription | null
}
