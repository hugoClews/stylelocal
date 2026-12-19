/**
 * One control system for the whole app.
 *
 * The sheets and the look cards set the language — soft radii that stay constant across
 * themes, a solid primary, outlined secondaries that invert on contact, pill chips and
 * filled fields — and every other surface uses the same recipes rather than a local
 * dialect. Colours come from the active theme; shape and behaviour do not.
 */

export const PANEL = 'panel p-6 mb-5'

/* ------------------------------- buttons -------------------------------- */

/** The one action that matters on a surface. Solid, never outlined. */
export const PRIMARY_BUTTON =
  'inline-flex items-center justify-center gap-2 rounded-field bg-action px-5 py-3 text-sm font-semibold ' +
  'text-action-ink transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 ' +
  'focus-visible:ring-ink focus-visible:ring-offset-2 focus-visible:ring-offset-surface ' +
  'disabled:cursor-not-allowed disabled:opacity-40'

/** Outlined, inverting on contact — the same behaviour as the card segments. */
export const SECONDARY_BUTTON =
  'inline-flex items-center justify-center gap-2 rounded-field border border-line bg-surface px-4 py-2.5 ' +
  'text-xs font-semibold text-ink transition hover:bg-action hover:text-action-ink ' +
  'focus-visible:bg-action focus-visible:text-action-ink focus-visible:outline-none ' +
  'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-surface disabled:hover:text-ink'

/** Destructive: quiet until touched, then unmistakable. */
export const DANGER_BUTTON =
  'inline-flex items-center justify-center gap-2 rounded-field border border-line bg-surface px-4 py-2.5 ' +
  'text-xs font-semibold text-danger transition hover:border-danger hover:bg-danger hover:text-white ' +
  'focus-visible:border-danger focus-visible:bg-danger focus-visible:text-white focus-visible:outline-none ' +
  'disabled:cursor-not-allowed disabled:opacity-40'

/** Text-weight action for dismissals and anything that must not compete. */
export const QUIET_BUTTON = 'text-xs text-muted transition hover:text-ink disabled:opacity-40'

/* ------------------------- segmented control ---------------------------- */

/** Wrapper for 2–3 peer actions that belong together. */
export const SEGMENT_GROUP = 'flex overflow-hidden rounded-field border border-line bg-surface'

export const SEGMENT =
  'flex-1 py-2.5 text-xs font-semibold text-ink transition hover:bg-action hover:text-action-ink ' +
  'focus-visible:bg-action focus-visible:text-action-ink focus-visible:outline-none ' +
  'disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-ink'

/** Narrow, glyph-only segment — destructive or iconographic. */
export const SEGMENT_DANGER =
  'w-10 shrink-0 py-2.5 text-sm leading-none text-muted transition hover:bg-danger hover:text-white ' +
  'focus-visible:bg-danger focus-visible:text-white focus-visible:outline-none'

export const SEGMENT_DIVIDER = 'w-px self-stretch bg-line'

/* -------------------------------- fields -------------------------------- */

export const FIELD_LABEL = 'mb-4 flex flex-col gap-2 text-sm font-medium text-ink'

export const FIELD_INPUT =
  'w-full rounded-field border border-line bg-page px-4 py-3 text-[15px] text-ink ' +
  'placeholder:text-muted placeholder:opacity-100 focus:border-ink focus:outline-none'

export const FIELD_SELECT = FIELD_INPUT

/** Pill toggle. Pair with CHIP_ON for the selected state. */
export const CHIP =
  'inline-flex items-center gap-2 rounded-pill border border-line bg-surface px-3.5 py-2.5 text-xs text-ink ' +
  'transition hover:border-selected has-checked:border-action has-checked:bg-action ' +
  'has-checked:font-semibold has-checked:text-action-ink'

export const CHIP_ON =
  'inline-flex items-center gap-2 rounded-pill border border-action bg-action px-3.5 py-2.5 text-xs ' +
  'font-semibold text-action-ink transition'

export const CONSENT = 'my-4 flex items-start gap-3 text-xs leading-relaxed text-muted'

/* --------------------------------- text --------------------------------- */

export const MUTED = 'text-sm text-muted leading-relaxed'

export const FINEPRINT = 'text-[11px] leading-relaxed text-muted'

export const HEADING = 'font-normal tracking-[-0.04em] text-ink'

/** Small-caps section label, the quiet voice between blocks. */
export const SECTION_LABEL = 'text-[10px] font-bold tracking-[0.13em] text-muted uppercase'

/* ------------------------------- sheets --------------------------------- */

export const SHEET =
  'm-auto w-[min(560px,94vw)] max-h-[92vh] overflow-auto rounded-dialog border border-line ' +
  'bg-surface text-ink shadow-sheet backdrop:bg-black/55 p-0'

export const SHEET_WIDE = SHEET.replace('w-[min(560px,94vw)]', 'w-[min(680px,94vw)]')

export const SHEET_LABEL = SECTION_LABEL

export const SHEET_INPUT = 'mt-2 ' + FIELD_INPUT

/** One-tap starting points for a free-text field. */
export const SHEET_SUGGESTION =
  'rounded-pill bg-image px-3 py-1.5 text-[11px] text-muted transition hover:bg-action hover:text-action-ink'

export const SHEET_CHIP = CHIP

export const SHEET_CHIP_ON = CHIP_ON

export const SHEET_DIVIDER = 'my-5 h-px bg-line'

export const SHEET_CONSENT = 'mt-5 flex items-start gap-2.5 text-[11px] leading-relaxed text-muted'

export const SHEET_FOOT = 'border-t border-line bg-image px-6 py-4'

export const SHEET_PRIMARY =
  'w-full rounded-field bg-action px-4 py-4 text-center text-sm font-semibold text-action-ink transition ' +
  'hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40'

export const SHEET_QUIET = QUIET_BUTTON
