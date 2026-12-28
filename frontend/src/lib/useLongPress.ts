import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { useEffect, useRef, type CSSProperties, type MouseEvent, type PointerEvent } from 'react'

const HOLD_MS = 500
const MOVE_PX = 10
/** No text selection or link preview while holding (iOS shows one for links). */
const style = { WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' } as CSSProperties

/**
 * What a hold opened is now under the finger: lifting it must not count as a tap there (it would
 * close a dialog by its backdrop, or press whatever button landed under it).
 */
function swallowRelease(onSwallowed: () => void) {
  const stop = (e: Event) => {
    window.removeEventListener('click', stop, true)
    onSwallowed()
    e.preventDefault()
    e.stopPropagation()
  }
  const released = () => {
    window.removeEventListener('pointerup', released, true)
    window.removeEventListener('pointercancel', released, true)
    // The tap, if the browser makes one, comes right after; only that one.
    window.addEventListener('click', stop, true)
    window.setTimeout(() => window.removeEventListener('click', stop, true), 100)
  }
  window.addEventListener('pointerup', released, true)
  window.addEventListener('pointercancel', released, true)
}

/**
 * Press and hold, with a finger or the mouse, on an element that also reacts to a tap: the tap
 * after a hold is swallowed. A right click does the same. Always a shortcut to something that
 * also has a visible button.
 */
export function useLongPress(onLongPress: () => void) {
  const timer = useRef<number | undefined>(undefined)
  const start = useRef({ x: 0, y: 0 })
  const held = useRef(false)
  const cancel = () => window.clearTimeout(timer.current)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const fire = (pressed: boolean) => {
    cancel()
    if (held.current) return
    held.current = true
    if (pressed) swallowRelease(() => { held.current = false })
    if (Capacitor.isNativePlatform()) void Haptics.impact({ style: ImpactStyle.Medium }).catch(() => undefined)
    onLongPress()
  }
  return {
    style,
    onPointerDown: (e: PointerEvent) => {
      cancel()
      held.current = false
      if (e.button !== 0) return // a right click is the context menu below
      start.current = { x: e.clientX, y: e.clientY }
      timer.current = window.setTimeout(() => fire(true), HOLD_MS)
    },
    onPointerMove: (e: PointerEvent) => {
      if (Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > MOVE_PX) cancel()
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    // Android sends this after a hold too; `held` keeps it to one action.
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault()
      fire(false)
    },
    onClickCapture: (e: MouseEvent) => {
      if (!held.current) return
      held.current = false
      e.preventDefault()
      e.stopPropagation()
    },
  }
}
