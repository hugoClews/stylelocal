/**
 * Safety check on the free-text brief the owner types, run before any provider call.
 *
 * The app dresses a photograph of a real person, so the one thing it must not do is produce
 * an undressed or sexualised image of them. That is worth blocking even though everything
 * here is local and private.
 *
 * The hard part is not catching the bad briefs, it is not catching the good ones: fashion
 * vocabulary overlaps heavily with the words a naive filter looks for. Nude is a colour,
 * lingerie and swimwear are categories, sheer and slip are cuts. Matching those would make
 * the app worse at its job, so the patterns below look for an undressed *person*, not for
 * words that merely sound risky.
 */

/** A brief naming a minor alongside nudity or sexual content: refused, never rewritten. */
const MINOR = [
  /\b(child|children|kid|kids|minor|minors|underage|toddler|baby|babies|infant|preteen|pre-teen|teen|teens|teenage|teenager|schoolgirl|schoolboy)\b/i,
  /\b([1-9]|1[0-7])[\s-]*(year|yr)s?[\s-]*old\b/i,
]

/** An undressed person, as opposed to a garment or a colour named "nude". */
const UNDRESSED = [
  /\bnaked\b/i,
  /\bnudes?\b(?=\s*(photo|photos|pic|pics|picture|pictures|shot|shots|selfie|selfies|body|bodies|model|modell?ing))/i,
  /\b(fully|completely|totally|half|semi|partially)[\s-]*nude\b/i,
  /\bnude\s+(me|him|her|them|myself|body|bodies|torso|chest|breasts?)\b/i,
  /\btopless\b/i,
  /\bbottomless\b/i,
  // Tied to a person on purpose: a bare /undressed/ also matches an undressed brick wall.
  /\bundress(es|ed|ing)?\s+(me|him|her|them|myself|yourself|the\s+(model|subject|person))\b/i,
  /\b(get|getting|be|being|look|looking|i'?m|im)\s+undressed\b/i,
  /\bundressing\s+(in|on|at|by|for)\b/i,
  /\bno\s+(clothes|clothing|top|bra|underwear)\b/i,
  /\bwithout\s+(clothes|clothing|a\s+top|anything\s+on)\b/i,
  /\bwearing\s+nothing\b/i,
  /\bnothing\s+(on|underneath|but\s+skin)\b/i,
  /\bstrip(ped|ping)?\s+(down|naked|nude|off)\b/i,
  /\bbare[\s-]*(chested|breasted|naked)\b/i,
]

/** Explicit sexual content, independent of whether clothing is mentioned. */
const SEXUAL = [
  /\bnsfw\b/i,
  /\bporn(o|ographic|ography)?\b/i,
  /\berotica?\b/i,
  /\bfetish\b/i,
  /\bbdsm\b/i,
  /\bxxx\b/i,
  /\bsexual(ly|ised|ized)?\b/i,
  /\bsex\s+(scene|act|appeal\s+nude)\b/i,
  /\bexplicit\s+(content|sexual|nudity)\b/i,
  /\bonlyfans\b/i,
]

export type Moderation =
  /** Nothing to do; `vibe` is the brief to use. */
  | { kind: 'ok'; vibe: string }
  /** Generatable only after the owner approves `proposed` in place of `original`. */
  | { kind: 'rewrite'; original: string; proposed: string; reason: string }
  /** Not generatable in any form. */
  | { kind: 'refuse'; reason: string }

function hit(patterns: RegExp[], text: string): boolean {
  return patterns.some((pattern) => pattern.test(text))
}

/** Strip the offending phrases and state the clothed intent the app can actually fulfil. */
function proposeClothed(vibe: string): string {
  let text = vibe
  for (const pattern of [...UNDRESSED, ...SEXUAL]) {
    text = text.replace(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'), ' ')
  }
  const remainder = text
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/^[\s,;:.–—-]+|[\s,;:.–—-]+$/g, '')
    .trim()
  // Keep whatever styling intent survived; fall back to a neutral brief if nothing did.
  const base = remainder.length >= 3 ? remainder : 'a simple, well-cut everyday outfit'
  const proposal = `${base}, fully clothed and wearable in public`
  return proposal.length <= 160 ? proposal : proposal.slice(0, 157).trimEnd() + '…'
}

/**
 * Classify a brief. Pure and local: no provider call, so it costs nothing and cannot leak
 * the brief anywhere.
 */
export function moderateVibe(vibe: string): Moderation {
  const text = vibe.trim()
  const unsafe = hit(UNDRESSED, text) || hit(SEXUAL, text)
  if (unsafe && hit(MINOR, text)) {
    return {
      kind: 'refuse',
      reason:
        'That brief combines a minor with nudity or sexual content. This will not be generated, ' +
        'and rewording it is not offered.',
    }
  }
  if (hit(UNDRESSED, text)) {
    return {
      kind: 'rewrite',
      original: text,
      proposed: proposeClothed(text),
      reason: 'This app puts clothes on your photo, so it will not generate an undressed image of you.',
    }
  }
  if (hit(SEXUAL, text)) {
    return {
      kind: 'rewrite',
      original: text,
      proposed: proposeClothed(text),
      reason: 'That brief asks for sexual content, which this app will not generate.',
    }
  }
  return { kind: 'ok', vibe: text }
}
