import { useCallback, useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import { useLeaveGuard } from './leaveGuard'

/**
 * Going back, on the screen and with the phone's button.
 *
 * Screens reached through an editor or a saved form can leave the same page twice in the
 * history. The trail below knows which page each entry is, so "up" returns to the parent's own
 * entry instead of adding another, and the phone's button never seems to do nothing.
 */
const trail: string[] = []
const overlays: { current: () => void }[] = []
/** The page that asks before the browser's back button leaves it, if there is one (useAskBeforeBack). */
let guard: ((event: PopStateEvent) => void) | null = null
// Added when the app loads, so it hears of a step back before the router does: the router would
// already have left the page.
if (typeof window !== 'undefined') window.addEventListener('popstate', (event) => guard?.(event), true)

const currentIndex = (): number | null => {
  const index: unknown = window.history.state?.idx
  // Not a number after an entry the router did not make (an opened invite link, a picker).
  return typeof index === 'number' && Number.isInteger(index) ? index : null
}

/** Mounted once inside the router: remembers the page of every history entry. */
export function HistoryTrail() {
  const { pathname, key } = useLocation()
  useEffect(() => {
    const index = currentIndex()
    if (index !== null) trail[index] = pathname
  }, [pathname, key])
  return null
}

/** How far back the nearest earlier entry of `path` is (negative), or null. */
export function stepsBackTo(path: string, entries: readonly string[], index: number | null): number | null {
  if (index === null) return null
  for (let i = index - 1; i >= 0; i--) if (entries[i] === path) return i - index
  return null
}

/** How far back the previous different page is (negative), or null when there is none. */
export function stepsToPreviousPage(entries: readonly string[], index: number | null): number | null {
  // An entry this module does not know (a picker's own, or from before a reload): one step.
  if (index === null || entries[index] === undefined) return -1
  for (let i = index - 1; i >= 0; i--) if (entries[i] !== entries[index]) return i - index
  return null
}

/** Back to the parent page: its own entry in the history, or in place of this one. */
export function useBackTo(parent: string): () => void {
  const navigate = useNavigate()
  return () => {
    const steps = stepsBackTo(parent.split('?')[0], trail, currentIndex())
    if (steps === null) navigate(parent, { replace: true })
    else navigate(steps)
  }
}

/**
 * Returns to the page a form was opened from, with a result for it. The page's own history entry
 * is used, so the form is gone from the history and the page is not in it twice.
 */
export function useReturnTo(): (to: string, state: unknown) => void {
  const navigate = useNavigate()
  return (to, state) => {
    const steps = stepsBackTo(to.split('?')[0], trail, currentIndex())
    if (steps === null) return navigate(to, { replace: true, state })
    window.addEventListener('popstate', () => navigate(to, { replace: true, state }), { once: true })
    navigate(steps)
  }
}

/** While mounted (and `enabled`), the phone's back button does this instead of leaving the page under it. */
export function useCloseOnBack(onClose: () => void, enabled = true): void {
  const latest = useRef(onClose)
  useEffect(() => { latest.current = onClose }, [onClose])
  useEffect(() => {
    if (!enabled) return
    overlays.push(latest)
    return () => { overlays.splice(overlays.indexOf(latest), 1) }
  }, [enabled])
}

/**
 * While `active`, the browser's back button asks before it leaves this page. The browser has already
 * moved when it tells us, so the router hears of it only once the answer is yes; on no, we return to
 * the page's own entry and nothing on it is lost. The result lets the page itself leave without asking.
 */
export function useAskBeforeBack(active: boolean, question: string): () => void {
  const allowed = useRef(false)
  useLeaveGuard(active, question) // the tab bar asks too
  useEffect(() => {
    if (!active) return
    const address = () => window.location.pathname + window.location.search
    const here = address()
    const index = currentIndex()
    const onPop = (event: PopStateEvent) => {
      // The same address: a step inside the page (the exercise picker), not away from it.
      if (allowed.current || address() === here) return
      event.stopImmediatePropagation()
      if (window.confirm(question)) {
        allowed.current = true
        window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
        return
      }
      const now = currentIndex()
      window.history.go(index !== null && now !== null ? index - now : 1)
    }
    guard = onPop
    return () => { if (guard === onPop) guard = null }
  }, [active, question])
  return useCallback(() => { allowed.current = true }, [])
}

/** The phone's back button: the open sheet, then the previous page, then out of the app. */
export function handleBackButton(canGoBack: boolean, exitApp: () => void): void {
  const overlay = overlays[overlays.length - 1]
  if (overlay) return overlay.current()
  const steps = canGoBack ? stepsToPreviousPage(trail, currentIndex()) : null
  if (steps === null) exitApp()
  else window.history.go(steps)
}
