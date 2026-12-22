import { useEffect, useLayoutEffect, useRef, type TouchEvent } from 'react'
import { Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom'

import { ErrorBoundary } from '../components/ErrorBoundary'
import { TabBar } from '../components/TabBar'
import { HeaderAccount } from '../components/headerAccount'
import { NotificationSetup } from '../features/auth/NotificationSetup'
import { AccountMenu } from '../features/auth/AccountMenu'
import { swipeDestination, tabRoutes } from '../components/tabNavigation'
import { isCoachSpacePath, rememberSpace } from '../features/coach/workspace'
import { useAuth } from '../lib/auth'
import { isAndroid } from '../lib/androidNotificationPermission'

/** Avoid stealing gestures from form fields, buttons, links or horizontally scrollable content. */
function isInteractiveTouch(target: EventTarget | null, root: HTMLElement): boolean {
  let element = target instanceof Element ? target : null
  while (element && element !== root) {
    if (element.matches('a,button,input,textarea,select,[contenteditable="true"],[role="slider"],[data-tab-swipe-ignore]')) return true
    if (element instanceof HTMLElement && element.scrollWidth > element.clientWidth + 8) {
      const overflow = getComputedStyle(element).overflowX
      if (overflow === 'auto' || overflow === 'scroll') return true
    }
    element = element.parentElement
  }
  return false
}

/** Where each history entry was scrolled to, so Back returns to the same place in a list. */
const scrollPositions = new Map<string, number>()

/**
 * A new screen starts at the top (the window keeps its offset across routes otherwise, so a tab
 * opened from a scrolled page began half way down). Back and forward return to where that entry was.
 * Only the path counts: a changed filter or #section on the same screen keeps its place.
 */
function useScrollPerScreen() {
  const { pathname, hash, key } = useLocation()
  const navigation = useNavigationType()
  const entry = useRef(key)
  const screen = useRef<string | null>(null)
  useEffect(() => {
    const save = () => scrollPositions.set(entry.current, window.scrollY)
    window.addEventListener('scroll', save, { passive: true })
    return () => window.removeEventListener('scroll', save)
  }, [])
  useLayoutEffect(() => {
    // Set before scrolling, so the scroll this causes is saved for the new entry, not the old one.
    entry.current = key
    if (screen.current === pathname) {
      // Same screen, new entry (a date or filter in the address): it keeps the current offset and
      // need not scroll, so record it now; otherwise Back to this entry would find no position.
      scrollPositions.set(key, window.scrollY)
      return
    }
    screen.current = pathname
    if (hash) return
    const saved = navigation === 'POP' ? scrollPositions.get(key) : undefined
    // Instant: the page sets smooth scrolling, which would visibly glide every screen change.
    window.scrollTo({ top: saved ?? 0, behavior: 'instant' })
    if (!saved) return
    // The screen's data often arrives after the first paint, and only then is the page tall enough:
    // keep trying for a moment, and stop as soon as the place is reached or the person scrolls.
    const until = performance.now() + 1500
    let frame = 0
    const stop = () => cancelAnimationFrame(frame)
    const retry = () => {
      if (Math.abs(window.scrollY - saved) <= 1 || performance.now() > until) return
      window.scrollTo({ top: saved, behavior: 'instant' })
      frame = requestAnimationFrame(retry)
    }
    frame = requestAnimationFrame(retry)
    window.addEventListener('wheel', stop, { once: true, passive: true })
    window.addEventListener('touchstart', stop, { once: true, passive: true })
    return () => {
      stop()
      window.removeEventListener('wheel', stop)
      window.removeEventListener('touchstart', stop)
    }
  }, [pathname, hash, navigation, key])
}

/** Responsive shell shared by the browser and Capacitor Android WebView. */
export function AppLayout() {
  const { me } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const { pathname } = location
  const isCoach = !!me?.profile.is_coach
  const start = useRef<{ x: number; y: number; at: number } | null>(null)
  const tabs = tabRoutes(pathname, isCoach)
  useScrollPerScreen()
  useEffect(() => {
    if (isCoach && me) rememberSpace(me.id, isCoachSpacePath(pathname) ? 'coach' : 'personal')
  }, [isCoach, me, pathname])

  const onTouchStart = (event: TouchEvent<HTMLElement>) => {
    start.current = null
    if (window.matchMedia('(min-width: 980px)').matches || event.touches.length !== 1) return
    if (!tabs.some((tab) => tab.to === pathname) || isInteractiveTouch(event.target, event.currentTarget)) return
    start.current = { x: event.touches[0].clientX, y: event.touches[0].clientY, at: Date.now() }
  }
  const onTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const origin = start.current
    start.current = null
    if (!origin || event.changedTouches.length !== 1) return
    const dx = event.changedTouches[0].clientX - origin.x
    const dy = event.changedTouches[0].clientY - origin.y
    const next = swipeDestination(pathname, tabs, dx, dy, Date.now() - origin.at, origin.x, window.innerWidth)
    if (next) navigate(next, { state: { tabMotion: dx < 0 ? 'next' : 'prev' } })
  }
  const direction = (location.state as { tabMotion?: string } | null)?.tabMotion
  const animation = direction === 'next' ? 'app-tab-enter-next' : direction === 'prev' ? 'app-tab-enter-prev' : ''
  return (
    <div className="app-shell pt-safe">
      <div aria-hidden className="fixed inset-x-0 top-0 z-30 h-[env(safe-area-inset-top)] bg-surface min-[980px]:hidden" />
      <main className="app-content" onTouchStart={onTouchStart} onTouchEnd={onTouchEnd} onTouchCancel={() => { start.current = null }}>
        {/* The account menu in the header of every screen. */}
        <HeaderAccount.Provider value={<AccountMenu />}>
          <div key={pathname} className={animation}><ErrorBoundary resetKey={pathname}><Outlet /></ErrorBoundary></div>
        </HeaderAccount.Provider>
      </main>
      <TabBar />
      {isAndroid() && me && <NotificationSetup key={me.id} ownerId={me.id} eligible={tabs.some((tab) => tab.to === pathname)} />}
    </div>
  )
}
