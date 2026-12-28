import { useSyncExternalStore } from 'react'

/** The part of the window that is really visible: the on-screen keyboard covers the rest. */
export interface VisibleArea { top: number; height: number; keyboard: boolean }

/** Less than this is a browser bar sliding away, not a keyboard. */
const KEYBOARD_PX = 120
let area: VisibleArea | null = null
/** The tallest the window has been at this width: Android may shrink the window itself for the keyboard. */
let full = { width: 0, height: 0 }

function typingSomewhere(): boolean {
  const el = document.activeElement
  return el instanceof HTMLElement && (el.isContentEditable || el.matches('input, textarea, select'))
}

function read(): VisibleArea | null {
  const viewport = window.visualViewport
  if (!viewport) return null
  if (full.width !== window.innerWidth) full = { width: window.innerWidth, height: 0 }
  full.height = Math.max(full.height, window.innerHeight)
  const top = Math.max(0, Math.round(viewport.offsetTop))
  // Zoomed in with two fingers, a smaller visible area is not a keyboard.
  const keyboard = viewport.scale < 1.05 && typingSomewhere() && full.height - viewport.height > KEYBOARD_PX
  return { top, height: Math.round(viewport.height), keyboard }
}

function subscribe(listener: () => void) {
  const viewport = window.visualViewport
  if (!viewport) return () => undefined
  const update = () => {
    const next = read()
    if (next && area && next.top === area.top && next.height === area.height && next.keyboard === area.keyboard) return
    area = next
    listener()
  }
  area = read()
  viewport.addEventListener('resize', update)
  viewport.addEventListener('scroll', update)
  window.addEventListener('focusin', update)
  window.addEventListener('focusout', update)
  return () => {
    viewport.removeEventListener('resize', update)
    viewport.removeEventListener('scroll', update)
    window.removeEventListener('focusin', update)
    window.removeEventListener('focusout', update)
  }
}

/** The visible area, following the on-screen keyboard; null where the browser cannot tell. */
export function useVisualViewport(): VisibleArea | null {
  return useSyncExternalStore(subscribe, () => (area ??= typeof window === 'undefined' ? null : read()), () => null)
}
