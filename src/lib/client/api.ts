/** Thin fetch helpers: every API error arrives as {error} and is surfaced verbatim. */

export async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  const result = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(result?.error || 'Request failed.')
  return result
}

export async function del<T>(path: string, fallbackError = 'Request failed.'): Promise<T> {
  // Content-Type keeps this a same-origin JSON request, which the server requires for writes.
  const response = await fetch(path, { method: 'DELETE', headers: { 'Content-Type': 'application/json' } })
  const result = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(result?.error || fallbackError)
  return result
}

export async function get<T>(path: string, fallbackError = 'Request failed.'): Promise<T> {
  const response = await fetch(path)
  const result = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(result?.error || fallbackError)
  return result
}

const COLOUR_WORDS = /\b(charcoal|burgundy|cream|olive|white|camel|navy|beige|black|grey|gray|brown)\b/gi

/** Recipe colour names are approximate swatches, never measured image colours. */
export function recipeColours(label: unknown): string {
  const names = [...String(label ?? '').matchAll(COLOUR_WORDS)].map((match) =>
    match[0].toLowerCase().replace('gray', 'grey'),
  )
  const unique = [...new Set(names)].map((name) => name[0].toUpperCase() + name.slice(1))
  return unique.join(', ') || 'Not specified'
}

export const RECIPE_SWATCHES: Record<string, string> = {
  Charcoal: '#36454f',
  Burgundy: '#800020',
  Cream: '#f4ead4',
  Olive: '#808000',
  White: '#f8f8f5',
  Camel: '#c19a6b',
  Navy: '#24365a',
  Beige: '#d2b48c',
  Black: '#1c1c1c',
  Grey: '#808080',
  Brown: '#795538',
}

export const ACCESSORY_OPTIONS: { value: string; label: string }[] = [
  { value: 'scarf', label: 'Scarf' },
  { value: 'bag', label: 'Bag' },
  { value: 'jewelry', label: 'Jewelry' },
  { value: 'belt', label: 'Belt' },
  { value: 'sunglasses', label: 'Sunglasses' },
]

export function formatKr(value: number): string {
  return value.toLocaleString('da-DK')
}
