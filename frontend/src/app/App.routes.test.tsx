// @vitest-environment happy-dom
// Which screen each entry address opens: the public site for anonymous web visitors, login in the
// installed app (Android or home screen), and the user's own space once signed in.
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Outlet, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

type Me = {
  id: string
  email_verification_required: boolean
  email_verified: boolean
  profile: { onboarding_completed_at: string | null; is_coach: boolean; is_content_editor: boolean }
}

const state = vi.hoisted(() => ({ native: false, standalone: false, me: null as Me | null }))

vi.mock('@capacitor/core', async (original) => {
  const actual = await original<typeof import('@capacitor/core')>()
  return { ...actual, Capacitor: { ...actual.Capacitor, isNativePlatform: () => state.native } }
})
vi.mock('../lib/auth', () => ({
  useAuth: () => ({ me: state.me, loading: false, unreachable: false, retry: () => {} }),
}))
const serviceCalls = vi.hoisted(() => ({ outbox: vi.fn(), native: vi.fn(), web: vi.fn() }))
vi.mock('../features/workout/sync', () => ({ useOutboxSync: serviceCalls.outbox }))
vi.mock('../features/workout/nativeWorkoutNotification', async original => ({ ...await original<typeof import('../features/workout/nativeWorkoutNotification')>(), useNativeWorkoutNotification: serviceCalls.native }))
vi.mock('../features/workout/webRestFeedback', async original => ({ ...await original<typeof import('../features/workout/webRestFeedback')>(), useWebWorkoutFeedback: serviceCalls.web }))
vi.mock('../features/coach/pendingCoach', () => ({ usePendingCoachRedirect: () => {} }))
vi.mock('./AppLayout', () => ({ AppLayout: () => <Outlet /> }))
vi.mock('../features/site/LandingPage', () => ({ LandingPage: () => <p>screen:site</p> }))
vi.mock('../features/auth/LoginPage', () => ({ LoginPage: () => <p>screen:login</p> }))
vi.mock('../features/auth/RegisterPage', () => ({ RegisterPage: () => <p>screen:register</p> }))
vi.mock('../features/auth/AccountEmailPages', () => ({
  ForgotPasswordPage: () => <p>screen:forgot</p>,
  ResetPasswordPage: () => <p>screen:reset</p>,
  VerifyEmailPage: () => <p>screen:verify</p>,
  EmailVerificationPendingPage: () => <p>screen:pending</p>,
}))
vi.mock('../features/today/TodayPage', () => ({ TodayPage: () => <p>screen:today</p> }))
vi.mock('../features/onboarding/OnboardingPage', () => ({ OnboardingPage: () => <p>screen:onboarding</p> }))
vi.mock('../features/coach/CoachRoutes', () => ({
  CoachRoot: () => <p>screen:coach</p>,
  CoachOnly: ({ children }: { children: React.ReactNode }) => children,
  InviteLinkLoggedOut: () => <p>screen:invite</p>,
  InviteLinkPage: () => <p>screen:invite</p>,
  RememberCoachLink: () => null,
  RememberInviteLink: () => null,
  ShortCoachLink: () => <p>screen:short</p>,
}))

let root: Root
let host: HTMLDivElement

function Where() {
  return <output data-path={useLocation().pathname} />
}

/** Opens `path` and waits for the lazily loaded screens to settle. */
async function open(path: string): Promise<{ screen: string; path: string }> {
  const { App } = await import('./App')
  await act(async () => root.render(<MemoryRouter initialEntries={[path]}><App /><Where /></MemoryRouter>))
  for (let i = 0; i < 500 && !host.textContent?.includes('screen:'); i++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)) })
  }
  return {
    screen: host.textContent?.match(/screen:(\w+)/)?.[1] ?? '',
    path: host.querySelector('output')?.getAttribute('data-path') ?? '',
  }
}

const member = (coach = false): Me => ({
  id: 'u1',
  email_verification_required: false,
  email_verified: true,
  profile: { onboarding_completed_at: '2026-01-01T00:00:00Z', is_coach: coach, is_content_editor: false },
})

// Import the entry module once; the private route chunk is still loaded on demand.
beforeAll(async () => { await import('./App') }, 60_000)

beforeEach(() => {
  state.native = false
  state.standalone = false
  state.me = null
  Object.values(serviceCalls).forEach(spy => spy.mockClear())
  localStorage.clear()
  window.matchMedia = ((query: string) => ({
    matches: state.standalone && query.includes('standalone'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('app entry routes', () => {
  it('shows the public site to an anonymous browser visitor at /', async () => {
    expect(await open('/')).toEqual({ screen: 'site', path: '/' })
  })

  it('starts account services only after web sign-in and keeps native logout reconciliation', async () => {
    const { App } = await import('./App')
    const render = () => act(async () => root.render(<MemoryRouter><App /></MemoryRouter>))
    await open('/')
    expect(serviceCalls.outbox).not.toHaveBeenCalled()
    state.me = member()
    await render()
    for (let i = 0; i < 500 && !serviceCalls.web.mock.calls.length; i++) {
      await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)) })
    }
    expect(serviceCalls.outbox).toHaveBeenLastCalledWith('u1')
    expect(serviceCalls.web).toHaveBeenLastCalledWith('u1', false)
    // Native stays mounted across sign-out to clear stale system notifications.
    state.native = true
    state.me = null
    await render()
    expect(serviceCalls.native).toHaveBeenLastCalledWith(undefined, false)
  })

  it('opens login at / in the Android app', async () => {
    state.native = true
    expect(await open('/')).toEqual({ screen: 'login', path: '/prijava' })
  })

  it('opens login at / in the web app installed on the home screen', async () => {
    state.standalone = true
    expect(await open('/')).toEqual({ screen: 'login', path: '/prijava' })
  })

  it.each([
    ['/prijava', 'login'],
    ['/registracija', 'register'],
    ['/lozinka/zaboravljena', 'forgot'],
    ['/lozinka/reset', 'reset'],
    ['/potvrda-emaila', 'verify'],
    ['/povezi/ABC123', 'invite'],
  ])('keeps %s reachable for anonymous visitors, installed app included', async (path, screen) => {
    state.native = true
    expect(await open(path)).toEqual({ screen, path })
  })

  it('shows the public site at / to a signed-in browser visitor too', async () => {
    state.me = member()
    expect(await open('/')).toEqual({ screen: 'site', path: '/' })
  })

  it('opens Today at / for a signed-in athlete in the installed app', async () => {
    state.native = true
    state.me = member()
    expect(await open('/')).toEqual({ screen: 'today', path: '/danas' })
  })

  it('opens the coach space at / for a signed-in coach in the home-screen app', async () => {
    state.standalone = true
    state.me = member(true)
    expect(await open('/')).toEqual({ screen: 'coach', path: '/trener' })
  })

  it('opens Today for a coach who last used the personal space', async () => {
    state.native = true
    state.me = member(true)
    localStorage.setItem('pomak.coachSpace.u1', 'personal')
    expect(await open('/')).toEqual({ screen: 'today', path: '/danas' })
  })

  // The account gates come before any route, the public site included: a session that still has
  // to verify its email or finish onboarding sees that screen at `/` too.
  it('keeps the email verification gate ahead of the site', async () => {
    state.me = { ...member(), email_verification_required: true, email_verified: false }
    expect((await open('/')).screen).toBe('pending')
  })

  it('keeps onboarding ahead of the site', async () => {
    state.me = { ...member(), profile: { ...member().profile, onboarding_completed_at: null } }
    expect((await open('/')).screen).toBe('onboarding')
  })

  it('lets a new coach start in the coach space and asks the personal questions in the personal space', async () => {
    state.me = { ...member(true), profile: { ...member(true).profile, onboarding_completed_at: null } }
    expect(await open('/trener')).toEqual({ screen: 'coach', path: '/trener' })
    act(() => root.unmount())
    root = createRoot(host)
    expect((await open('/danas')).screen).toBe('onboarding')
  })

  it('sends the old /o-pomaku address to the site home', async () => {
    expect(await open('/o-pomaku')).toEqual({ screen: 'site', path: '/' })
    act(() => root.unmount())
    root = createRoot(host)
    state.me = member()
    expect(await open('/o-pomaku')).toEqual({ screen: 'site', path: '/' })
  })

  it('takes a signed-in user from the error screen address (/prijava) to their own space', async () => {
    state.me = member(true)
    expect(await open('/prijava')).toEqual({ screen: 'coach', path: '/trener' })
  })

  it('keeps recovery links working with a session open', async () => {
    state.me = member()
    expect(await open('/lozinka/reset')).toEqual({ screen: 'reset', path: '/lozinka/reset' })
  })
})
