import Link from 'next/link'
import { SECONDARY_BUTTON } from './ui'

/**
 * Sticky header: branding, Profile, and the session escape hatch. The palette is not a
 * setting any more — one light theme, with the dark one chosen by the operating system.
 */
export function Header({
  onNewBatch,
  showNewBatch,
  below,
}: {
  onNewBatch?: () => void
  showNewBatch?: boolean
  /** Status row docked inside the sticky header, so progress is never scrolled away. */
  below?: React.ReactNode
}) {
  return (
    <header className="sticky top-0 z-20 border-b border-line bg-surface">
      <div className="mx-auto flex max-w-[1540px] flex-wrap items-center justify-between gap-3.5 px-4 py-3 sm:px-7">
        <Link href="/" className="text-base font-semibold uppercase tracking-[0.13em] text-ink no-underline">
          StyleLocal<b>.</b>
        </Link>
        <div className="flex items-center gap-2 sm:gap-3.5">
          <Link href="/profile" className={SECONDARY_BUTTON + ' whitespace-nowrap no-underline'}>
            Profile
          </Link>
          {showNewBatch && onNewBatch ? (
            <button type="button" className={SECONDARY_BUTTON + ' whitespace-nowrap'} onClick={onNewBatch}>
              Start over →
            </button>
          ) : null}
        </div>
      </div>
      {below}
    </header>
  )
}
