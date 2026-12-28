import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useCloseOnBack } from '../lib/backNavigation'
import { useFocusTrap } from '../lib/focusTrap'
import { useVisualViewport } from '../lib/useVisualViewport'

/**
 * Modal dialog in the middle of the screen (the name is historical: it used to rise from the bottom). Closes on Escape, a tap outside or ✕; locks the
 * page scroll and keeps keyboard focus inside until it closes (then returns it to the trigger).
 */
export function BottomSheet({
  label,
  kicker,
  leading,
  title,
  onClose,
  initialFocus,
  children,
}: {
  /** Accessible name of the dialog. */
  label: string
  /** Small line above the title (e.g. the exercise and set). */
  kicker?: string
  /** Optional visual identifier above the heading. */
  leading?: ReactNode
  title: string
  onClose: () => void
  /** Element to focus first; the first control otherwise. */
  initialFocus?: (root: HTMLElement) => HTMLElement | null
  children: ReactNode
}) {
  const { t } = useTranslation()
  const dialog = useRef<HTMLElement>(null)
  useFocusTrap(dialog, () => (dialog.current && initialFocus ? initialFocus(dialog.current) : null))

  useCloseOnBack(onClose)
  // With the keyboard open the dialog sits in what is left of the screen, never behind it.
  const area = useVisualViewport()
  const typing = area?.keyboard ? area : null

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
    }
  }, [onClose])

  return (
    <div className="sheet-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" onClick={onClose} role="presentation"
      style={typing ? { top: typing.top, height: typing.height, bottom: 'auto', paddingBlock: 8 } : undefined}>
      <section
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        style={typing ? { maxHeight: typing.height - 16 } : undefined}
        className="sheet-dialog max-h-[min(88dvh,760px)] w-full max-w-lg overflow-y-auto overscroll-contain rounded-3xl bg-surface p-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {leading && <div className="mb-3">{leading}</div>}
            {kicker && <p className="truncate text-xs font-semibold text-muted">{kicker}</p>}
            <h2 className={leading ? "text-xl font-semibold" : "text-lg font-semibold"}>{title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label={t('common.close')} className="-mr-2 -mt-1 flex size-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-line">
            ✕
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}
