// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const qr = vi.hoisted(() => vi.fn(async () => [[true, false], [false, true]]))
vi.mock('../coach/workspace', async (original) => ({ ...await original<typeof import('../coach/workspace')>(), qrModules: qr }))

const state = vi.hoisted(() => ({ native: false, me: null as null | { id: string; profile?: { is_coach?: boolean } } }))

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => state.native } }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: state.me }) }))
vi.mock('../../components/LanguageMenu', () => ({ LanguageMenu: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => (key === 'common.tagline' ? 'A. B. C.' : key), i18n: { language: 'sr-Latn' } }),
}))

let root: Root
let host: HTMLDivElement

async function show(ui: React.ReactNode) {
  await act(async () => root.render(<MemoryRouter>{ui}</MemoryRouter>))
}

beforeEach(() => {
  state.native = false
  state.me = null
  qr.mockClear()
  vi.unstubAllEnvs()
  vi.resetModules()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.scrollTo = () => {}
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('public site', () => {
  it('loads the QR encoder only when the card approaches the viewport, once per mount', async () => {
    let callback: IntersectionObserverCallback
    const disconnect = vi.fn()
    const observe = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: IntersectionObserverCallback) { callback = cb }
      observe = observe
      disconnect = disconnect
    })
    const { QrCard } = await import('./SitePieces')
    await show(<QrCard />)
    const card = host.querySelector('.site-qr')!
    expect(observe).toHaveBeenCalledWith(card)
    expect(qr).not.toHaveBeenCalled()
    const emit = (isIntersecting: boolean) => callback([{ target: card, isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver)
    await act(async () => emit(false))
    expect(qr).not.toHaveBeenCalled()
    await act(async () => { emit(true); emit(true) })
    expect(qr).toHaveBeenCalledTimes(1)
    expect(disconnect).toHaveBeenCalled()
    expect(host.querySelector('svg[role="img"]')).toBeTruthy()
  })

  it('keeps the QR card working without IntersectionObserver', async () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    const { QrCard } = await import('./SitePieces')
    await show(<QrCard />)
    expect(qr).toHaveBeenCalledTimes(1)
    expect(host.querySelector('svg[role="img"]')).toBeTruthy()
  })

  it('shows the landing page with sign-up and the browser version while no APK is published', async () => {
    const { LandingPage } = await import('./LandingPage')
    await show(<LandingPage />)
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(links).toContain('/registracija')
    expect(links).toContain('/za-trenere')
    expect(host.textContent).toContain('site.download.leadSoon')
    // The full install steps live on their own page.
    expect(links).toContain('/preuzmi')
    // Every menu item is its own page, Questions included.
    expect(links).toContain('/pitanja')
    expect(document.title).toBe('site.meta.home')
  })

  it('opens on a home page with a way in for athletes and for coaches', async () => {
    const { LandingPage } = await import('./LandingPage')
    await show(<LandingPage />)
    const doors = [...host.querySelectorAll('a.site-path')].map((a) => a.getAttribute('href'))
    expect(doors).toEqual(['/za-vezbace', '/za-trenere'])
    // No menu item is marked current on the home page.
    expect(host.querySelector('[aria-current=page]')).toBeNull()
  })

  it('marks For athletes as the current page on its own page', async () => {
    const { AthletesPage } = await import('./AthletesPage')
    await act(async () => root.render(<MemoryRouter initialEntries={['/za-vezbace']}><AthletesPage /></MemoryRouter>))
    expect(host.querySelector('[aria-current=page]')?.getAttribute('href')).toBe('/za-vezbace')
    expect(host.textContent).toContain('site.library.title')
  })

  it('switches the athletes hero screen when a tagline line is picked', async () => {
    const { AthletesPage } = await import('./AthletesPage')
    await show(<AthletesPage />)
    const tabs = [...host.querySelectorAll<HTMLButtonElement>('[role=tab]')]
    expect(tabs.map((tab) => tab.textContent)).toEqual(['site.hero.line1', 'site.hero.line2', 'site.hero.line3'])
    expect(tabs[0].getAttribute('aria-selected')).toBe('true')
    await act(async () => tabs[2].click())
    expect(tabs[2].getAttribute('aria-selected')).toBe('true')
    expect(host.querySelector('[aria-live]')?.textContent).toBe('site.hero.text3')
    // Picking a line stops the automatic advance (no timer bar left).
    expect(host.querySelector('.site-switch-timer')).toBeNull()
  })

  it('renders only the visible week-flow layout and switches on a viewport change', async () => {
    const listeners = new Set<(event: MediaQueryListEvent) => void>()
    let sticky = false
    vi.stubGlobal('matchMedia', (query: string) => ({
      get matches() { return query === '(min-width: 900px) and (min-height: 720px)' && sticky },
      addEventListener: (_event: string, cb: (event: MediaQueryListEvent) => void) => listeners.add(cb),
      removeEventListener: (_event: string, cb: (event: MediaQueryListEvent) => void) => listeners.delete(cb),
    }))
    const { WeekFlow } = await import('./HomeSections')
    await show(<WeekFlow />)
    expect(host.querySelectorAll('.site-flow-peek')).toHaveLength(4)
    expect(host.querySelectorAll('.site-flow-sticky')).toHaveLength(0)
    await act(async () => {
      sticky = true
      listeners.forEach(cb => cb({ matches: true } as MediaQueryListEvent))
    })
    expect(host.querySelectorAll('.site-flow-peek')).toHaveLength(0)
    expect(host.querySelectorAll('.site-flow-sticky .site-screen')).toHaveLength(4)
    await act(async () => {
      sticky = false
      listeners.forEach(cb => cb({ matches: false } as MediaQueryListEvent))
    })
    expect(host.querySelectorAll('.site-flow-peek')).toHaveLength(4)
    expect(host.querySelectorAll('.site-flow-sticky')).toHaveLength(0)
  })

  it('offers the APK once its address is configured', async () => {
    vi.stubEnv('VITE_ANDROID_APK_URL', 'https://example.test/pomak.apk')
    const { LandingPage } = await import('./LandingPage')
    await show(<LandingPage />)
    const apk = host.querySelector('a[download]')
    expect(apk?.getAttribute('href')).toBe('https://example.test/pomak.apk')
  })

  it('asks about Google Play only once the APK is offered', async () => {
    const { FaqPage } = await import('./FaqPage')
    await show(<FaqPage />)
    expect(host.textContent).toContain('site.faq.q1')
    expect(host.textContent).not.toContain('site.faq.q5')
    act(() => root.unmount())
    root = createRoot(host)
    vi.stubEnv('VITE_ANDROID_APK_URL', 'https://example.test/pomak.apk')
    vi.resetModules()
    const withApk = await import('./FaqPage')
    await show(<withApk.FaqPage />)
    expect(host.textContent).toContain('site.faq.q5')
  })

  it('opens the app instead of sign-up for a logged-in visitor', async () => {
    state.me = { id: 'u1' }
    const { CoachesSitePage } = await import('./CoachesSitePage')
    await show(<CoachesSitePage />)
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(links).toContain('/danas')
    // The site's home is `/` for everyone in a browser.
    expect(links).toContain('/')
    expect(links).toContain('/registracija?nalog=trener')
  })

  it('opens the coach space for a logged-in coach', async () => {
    state.me = { id: 'c1', profile: { is_coach: true } }
    const { FaqPage } = await import('./FaqPage')
    await show(<FaqPage />)
    const open = [...host.querySelectorAll('a.site-btn--action')].map((a) => a.getAttribute('href'))
    expect(open).toContain('/trener')
  })

  it('switches the site between light and dark in one tap and remembers the choice', async () => {
    localStorage.removeItem('pomak.theme')
    const theme = await import('../../lib/theme')
    theme.initializeTheme()
    const { SiteLayout } = await import('./SiteLayout')
    await show(<SiteLayout><p>page</p></SiteLayout>)
    const toggle = () => host.querySelector<HTMLButtonElement>('button[aria-label^="site.nav.theme"]')!
    expect(toggle().getAttribute('aria-label')).toBe('site.nav.themeDark')
    await act(async () => toggle().click())
    expect(document.documentElement.dataset.pomakMode).toBe('dark')
    expect(localStorage.getItem('pomak.theme')).toBe('dark')
    expect(toggle().getAttribute('aria-label')).toBe('site.nav.themeLight')
    await act(async () => toggle().click())
    expect(document.documentElement.dataset.pomakMode).toBe('light')
    expect(localStorage.getItem('pomak.theme')).toBe('light')
  })

  it('treats the Android app and the home-screen web app as installed', async () => {
    const { isInstalledApp } = await import('./siteConfig')
    expect(isInstalledApp()).toBe(false)
    state.native = true
    expect(isInstalledApp()).toBe(true)
    state.native = false
    window.matchMedia = ((query: string) => ({ matches: query === '(display-mode: standalone)' })) as unknown as typeof window.matchMedia
    expect(isInstalledApp()).toBe(true)
  })
})
