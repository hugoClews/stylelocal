import { useEffect, useRef, type RefObject } from 'react'

/**
 * Keep a <dialog>'s React state in step with however it actually closed, and swallow Escape
 * when the sheet must not close.
 *
 * Two platform facts shape this, both verified in Chrome against a bare dialog:
 *  - `cancel` does not bubble, so React's delegated `onCancel` prop never fires at all.
 *  - Escape is routed through a CloseWatcher. `preventDefault()` on `cancel` is ignored
 *    without user activation, so no cancel handler can reliably hold a dialog open.
 *
 * So Escape is intercepted earlier, at keydown in the capture phase, where cancelling the
 * event does stop the close request; and every other close path (the dialog's own close(),
 * a form submit, the browser) is mirrored back into React through the `close` event.
 *
 * @param isOpen  whether React intends the dialog to be open — stops the mirrored `close`
 *                from re-notifying when React itself asked for the close.
 * @param onEscape return true to swallow Escape and keep the dialog open.
 */
export function useDialogCancel(
  ref: RefObject<HTMLDialogElement | null>,
  isOpen: boolean,
  onClose: () => void,
  onEscape?: () => boolean,
) {
  const latest = useRef({ isOpen, onClose, onEscape })
  // Refreshed after every render rather than during it: writing a ref mid-render is unsafe
  // under concurrent rendering, and events can only fire once the commit has happened.
  useEffect(() => {
    latest.current = { isOpen, onClose, onEscape }
  })

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return

    const handleClose = () => {
      // Only report closes React did not ask for; otherwise this echoes its own state change.
      if (latest.current.isOpen) latest.current.onClose()
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !dialog.open) return
      if (latest.current.onEscape?.()) {
        event.preventDefault()
        event.stopPropagation()
      }
    }

    dialog.addEventListener('close', handleClose)
    document.addEventListener('keydown', handleKeyDown, true)
    return () => {
      dialog.removeEventListener('close', handleClose)
      document.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [ref])
}
