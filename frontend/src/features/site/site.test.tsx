// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ native: false, me: null as null | { id: number } }))

vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => state.native } }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: state.me }) }))
vi.mock('../../components/LanguageMenu', () => ({ LanguageMenu: () => null }))
vi.mock('../training/ExerciseImage', () => ({ ExerciseThumb: () => null }))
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
})

describe('public site', () => {
  it('shows the landing page with sign-up and the browser version while no APK is published', async () => {
    const { LandingPage } = await import('./LandingPage')
    await show(<LandingPage />)
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(links).toContain('/registracija')
    expect(links).toContain('/za-trenere')
    expect(host.textContent).toContain('site.download.androidSoon')
    expect(host.textContent).toContain('site.download.leadSoon')
    // The Google Play question waits for a published APK.
    expect(host.textContent).not.toContain('site.faq.q5')
    expect(document.title).toBe('site.meta.home')
  })

  it('offers the APK once its address is configured', async () => {
    vi.stubEnv('VITE_ANDROID_APK_URL', 'https://example.test/pomak.apk')
    const { LandingPage } = await import('./LandingPage')
    await show(<LandingPage />)
    const apk = host.querySelector('a[download]')
    expect(apk?.getAttribute('href')).toBe('https://example.test/pomak.apk')
    expect(host.textContent).toContain('site.faq.q5')
  })

  it('opens the app instead of sign-up for a logged-in visitor', async () => {
    state.me = { id: 1 }
    const { CoachesSitePage } = await import('./CoachesSitePage')
    await show(<CoachesSitePage />)
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))
    expect(links).toContain('/danas')
    expect(links).toContain('/registracija?nalog=trener')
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
