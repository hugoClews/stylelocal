import type { SavedLook } from './types'

/**
 * Local filtering for the saved gallery: matches every entered word against the
 * recipe, any consented colour-scan labels and any stored visual description.
 * Typing never sends an image anywhere.
 */
export function matchesSavedLook(look: SavedLook, query: string): boolean {
  const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  if (!words.length) return true
  const description = look.description
  const text = [
    look.title,
    look.vibe,
    look.city,
    ...(look.parts ?? []).map((part) => part.label),
    ...(look.colour_scan ?? []).flatMap((part) => [part.label, part.name]),
    description?.summary,
    description?.style,
    ...(description?.items ?? []).flatMap((part) => [part.type, part.colour, part.material, part.fit, part.details]),
  ]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase()
  return words.every((word) => text.includes(word))
}
