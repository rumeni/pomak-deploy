// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, useEffect, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { DirectoryCoach } from './directoryApi'

const ANA = '11111111-1111-4111-8111-111111111111'
const BOJAN = '22222222-2222-4222-8222-222222222222'
const CECA = '33333333-3333-4333-8333-333333333333'
const DUSAN = '44444444-4444-4444-8444-444444444444'

const server = vi.hoisted(() => ({ calls: [] as string[], respond: null as null | ((url: string) => unknown) }))
const user = vi.hoisted(() => ({ me: { id: 'athlete-1' } as { id: string } | null }))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string, config?: { params?: Record<string, unknown> }) => {
      server.calls.push(`GET ${url}${config?.params ? ` ${JSON.stringify(config.params)}` : ''}`)
      const data = await server.respond?.(url)
      if (data instanceof Error) throw data
      return { data }
    }),
    put: vi.fn(async () => ({ data: {} })),
    delete: vi.fn(async () => ({ data: null })),
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('../../lib/currentUser', () => ({ getCurrentUserId: () => user.me?.id ?? null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { publicProfileUrl, shareLink, savePendingCoach, takePendingCoach, isCoachId } = await import('./publicProfile')
const { readCompared, toggleCompared, MAX_COMPARED } = await import('./compareModel')
const { PublicCoachPage } = await import('./PublicCoachPage')
const { ComparePage, CompareToggle } = await import('./ComparePage')
const { ShareProfileSheet } = await import('./ShareProfile')
const { usePendingCoachRedirect } = await import('./pendingCoach')
const { savePendingInvite, peekPendingInvite } = await import('./workspace')

let root: Root | null = null
let host: HTMLDivElement

function coach(id: string, extra: Partial<DirectoryCoach> = {}): DirectoryCoach {
  return { id, name: `Coach ${id.slice(0, 1)}`, years_experience: 3, specialties: [], qualifications: '', bio: '', work_mode: 'online', gym_name: '', city: '',
    photo: null, accepting_clients: true, favorite: false, rating: { average: null, count: 0 }, pricing: null, ...extra } as DirectoryCoach
}

async function settle() {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

const where = { path: '' }
function Where() {
  const { pathname } = useLocation()
  useEffect(() => { where.path = pathname }, [pathname])
  return null
}

async function render(node: ReactNode, at = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  root = createRoot(host)
  await act(async () => {
    root!.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[at]}>
          <Where />
          <Routes>
            <Route path="/treneri/:id" element={node} />
            <Route path="*" element={node} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await settle()
  return client
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  server.calls = []
  server.respond = null
  user.me = { id: 'athlete-1' }
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host.remove()
})

describe('public profile links', () => {
  it('builds the short link and ready messages for each app', () => {
    expect(publicProfileUrl('https://pomak.app/', ANA)).toBe(`https://pomak.app/t/${ANA}`)
    const url = publicProfileUrl('https://pomak.app', ANA)
    expect(shareLink('whatsapp', 'Pogledaj & vidi:', url)).toBe(`https://wa.me/?text=${encodeURIComponent(`Pogledaj & vidi: ${url}`)}`)
    expect(shareLink('viber', 'Hi', url)).toBe(`viber://forward?text=${encodeURIComponent(`Hi ${url}`)}`)
    expect(shareLink('sms', 'Hi', url)).toBe(`sms:?&body=${encodeURIComponent(`Hi ${url}`)}`)
  })

  it('remembers a profile for after login once, and only a real coach id, for a day', () => {
    savePendingCoach('not-an-id')
    expect(takePendingCoach()).toBeNull()
    savePendingCoach(ANA, 1_000)
    expect(takePendingCoach(2_000)).toBe(ANA)
    expect(takePendingCoach(2_000)).toBeNull()  // used once
    savePendingCoach(ANA, 0)
    expect(takePendingCoach(25 * 60 * 60 * 1000)).toBeNull()  // too old
    expect(isCoachId(ANA)).toBe(true)
    expect(isCoachId('../admin')).toBe(false)
  })
})

describe('the comparison list', () => {
  it('holds at most three coaches, separately for each account', () => {
    expect(toggleCompared('a', ANA)).toBe(true)
    expect(toggleCompared('a', BOJAN)).toBe(true)
    expect(toggleCompared('a', CECA)).toBe(true)
    expect(toggleCompared('a', DUSAN)).toBe(false)
    expect(readCompared('a')).toEqual([ANA, BOJAN, CECA])
    expect(readCompared('b')).toEqual([])
    expect(toggleCompared('a', BOJAN)).toBe(true)  // removing always works
    expect(readCompared('a')).toEqual([ANA, CECA])
    expect(MAX_COMPARED).toBe(3)
  })

  it('ignores damaged storage', () => {
    localStorage.setItem('pomak.compare.a', '{"oops":1}')
    expect(readCompared('a')).toEqual([])
    localStorage.setItem('pomak.compare.a', 'not json')
    expect(readCompared('a')).toEqual([])
    localStorage.setItem('pomak.compare.a', JSON.stringify(['bad', ANA, ANA.toUpperCase(), BOJAN]))
    expect(readCompared('a')).toEqual([ANA, BOJAN])
    expect(toggleCompared('a', '../admin')).toBe(false)
  })

  it('the profile button adds and removes, and stops at three', async () => {
    toggleCompared('athlete-1', BOJAN)
    toggleCompared('athlete-1', CECA)
    toggleCompared('athlete-1', DUSAN)
    await render(<CompareToggle coachId={ANA} />)
    const button = host.querySelector('button')!
    expect(button.disabled).toBe(true)
    expect(host.textContent).toContain('coachSpace.compare.full(3)')
    await act(async () => { toggleCompared('athlete-1', DUSAN) })
    expect(host.querySelector('button')!.disabled).toBe(false)
    await act(async () => { host.querySelector('button')!.click() })
    expect(readCompared('athlete-1')).toEqual([BOJAN, CECA, ANA])
    expect(host.querySelector('button')!.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('the public profile without an account', () => {
  beforeEach(() => { user.me = null })

  it('shows the coach, prices and anonymous reviews, and asks to sign up without sending anything', async () => {
    server.respond = () => ({
      coach: coach(ANA, { name: 'Ana', bio: 'Snaga.' }),
      services: [{ id: 's1', category: 'individual', name: 'Personalni', description: '', price_type: 'fixed', price: '2500.00', currency: 'RSD',
        billing_period: 'per_session', duration_minutes: 60, sessions_count: null, free_consultation: false, visible: true, position: 0 }],
      reviews: [{ rating: 5, text: 'Odlično.', created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z', reply: '', replied_at: null, verified: true }],
    })
    await render(<PublicCoachPage />, `/treneri/${ANA}`)
    expect(server.calls).toEqual([`GET /public/coaches/${ANA}/`])
    expect(host.textContent).toContain('Ana')
    expect(host.textContent).toContain('Personalni')
    expect(host.textContent).toContain('Odlično.')
    expect(host.textContent).toContain('coachSpace.reviews.anonymous')
    const signUp = [...host.querySelectorAll('button')].find((b) => b.textContent === 'coachSpace.publicProfile.signUp')!
    await act(async () => { signUp.click() })
    expect(where.path).toBe('/registracija')
    expect(takePendingCoach()).toBe(ANA)
    expect(server.calls.filter((c) => !c.startsWith('GET'))).toEqual([])
  })

  it('keeps an open share sheet through a background refresh and removes a withdrawn profile', async () => {
    const profile = { coach: coach(ANA, { name: 'Ana' }), services: [], reviews: [] }
    server.respond = () => profile
    const client = await render(<PublicCoachPage />, `/treneri/${ANA}`)
    const share = host.querySelector<HTMLButtonElement>('button[aria-label="coachSpace.share.open(Ana)"]')!
    expect(share).not.toBeNull()
    await act(async () => { share.click() })
    const link = () => document.querySelector('a[href^="https://wa.me/"]')
    expect(link()).not.toBeNull()

    let respond!: (value: typeof profile) => void
    server.respond = () => new Promise<typeof profile>((resolve) => { respond = resolve })
    let refreshing!: Promise<void>
    await act(async () => {
      refreshing = client.invalidateQueries({ queryKey: ['public-coach', ANA] })
    })
    await settle()
    expect(server.calls.length).toBe(2)
    expect(link()).not.toBeNull()
    expect(host.textContent).toContain('Ana')

    await act(async () => { respond(profile); await refreshing })
    await settle()
    expect(link()).not.toBeNull()

    server.respond = () => Object.assign(new Error('gone'), { response: { status: 404 } })
    await act(async () => { await client.invalidateQueries({ queryKey: ['public-coach', ANA] }) })
    await settle()
    expect(link()).toBeNull()
    expect(host.textContent).toContain('coachSpace.publicProfile.goneTitle')
    expect(host.querySelector('button[aria-label="coachSpace.share.open(Ana)"]')).toBeNull()
  })

  it('a profile that is no longer public says so', async () => {
    server.respond = () => Object.assign(new Error('gone'), { response: { status: 404 } })
    await render(<PublicCoachPage />, `/treneri/${ANA}`)
    expect(host.textContent).toContain('coachSpace.publicProfile.goneTitle')
  })

  it('a wrong link asks nothing of the server', async () => {
    await render(<PublicCoachPage />, '/treneri/omiljeni')
    expect(server.calls).toEqual([])
    expect(host.textContent).toContain('coachSpace.publicProfile.goneTitle')
  })
})

describe('sharing', () => {
  it('offers WhatsApp, Viber and SMS with the link, and copies it', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    await render(<ShareProfileSheet coachId={ANA} name="Ana" own={false} onClose={() => {}} />)
    const links = [...host.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '')
    const url = `${window.location.origin}/t/${ANA}`
    expect(links.some((l) => l.startsWith('https://wa.me/?text=') && l.includes(encodeURIComponent(url)))).toBe(true)
    expect(links.some((l) => l.startsWith('viber://forward?text='))).toBe(true)
    expect(links.some((l) => l.startsWith('sms:'))).toBe(true)
    const copy = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('coachSpace.share.copy'))!
    await act(async () => { copy.click() })
    await settle()
    expect(writeText).toHaveBeenCalledWith(url)
    expect(host.textContent).toContain('coachSpace.share.copied')
  })
})

describe('the comparison screen', () => {
  it('shows coaches side by side and "not provided" for what they did not enter', async () => {
    toggleCompared('athlete-1', ANA)
    toggleCompared('athlete-1', BOJAN)
    server.respond = () => ({
      coaches: [
        { coach: coach(ANA, { name: 'Ana', years_experience: null, work_mode: '' }), services: [] },
        { coach: coach(BOJAN, { name: 'Bojan', city: 'Beograd' }), services: [] },
      ],
      missing: 0,
    })
    await render(<ComparePage />, '/treneri/uporedi')
    expect(server.calls[0]).toContain(`"ids":"${ANA},${BOJAN}"`)
    expect(host.textContent).toContain('Ana')
    expect(host.textContent).toContain('Bojan')
    expect(host.textContent).toContain('Beograd')
    expect(host.textContent).toContain('coachSpace.compare.notListed')
    // No invented score or ranking anywhere.
    expect(host.textContent).not.toMatch(/score|best|najbolj/i)
  })

  it('lines up prices only within the same kind, unit and currency', async () => {
    toggleCompared('athlete-1', ANA)
    toggleCompared('athlete-1', BOJAN)
    const price = (category: string, amount: string, billing: string, currency: string, from = false) =>
      ({ category, amount, billing_period: billing, currency, sessions_count: null, from })
    server.respond = () => ({
      coaches: [
        { coach: coach(ANA, { name: 'Ana', pricing: { starting: null, on_request: false, free_consultation: false, services: 1,
          prices: [price('individual', '2500.00', 'per_session', 'RSD')] } as never }), services: [] },
        { coach: coach(BOJAN, { name: 'Bojan', pricing: { starting: null, on_request: false, free_consultation: false, services: 2,
          prices: [price('online_coaching', '40.00', 'monthly', 'EUR'), price('individual', '1500.00', 'per_session', 'RSD', true)] } as never }), services: [] },
      ],
      missing: 0,
    })
    await render(<ComparePage />, '/treneri/uporedi')
    const sections = [...host.querySelectorAll('section')].map((el) => el.getAttribute('aria-label'))
    const individual = sections.indexOf('coachSpace.pricing.category_individual · coachSpace.pricing.billing_per_session, RSD')
    const online = sections.indexOf('coachSpace.pricing.category_online_coaching · coachSpace.pricing.billing_monthly, EUR')
    expect(individual).toBeGreaterThanOrEqual(0)
    expect(online).toBeGreaterThan(individual)  // fixed order: kind, then unit, then currency
    const cells = (i: number) => [...host.querySelectorAll('section')[i].querySelectorAll('div > div')].map((d) => d.textContent)
    expect(cells(individual)[0]).toContain('2.500')
    expect(cells(individual)[1]).toContain('coachSpace.pricing.from')
    expect(cells(online)[0]).toBe('coachSpace.compare.notListed')  // Ana has no monthly EUR price: never converted
  })

  it('drops coaches who left the directory', async () => {
    toggleCompared('athlete-1', ANA)
    toggleCompared('athlete-1', BOJAN)
    toggleCompared('athlete-1', CECA)
    server.respond = () => ({ coaches: [{ coach: coach(ANA), services: [] }, { coach: coach(BOJAN), services: [] }], missing: 1 })
    await render(<ComparePage />, '/treneri/uporedi')
    expect(host.textContent).toContain('coachSpace.compare.missing(1)')
    expect(readCompared('athlete-1')).toEqual([ANA, BOJAN])
  })

  it('with fewer than two coaches explains what to do and asks nothing', async () => {
    toggleCompared('athlete-1', ANA)
    await render(<ComparePage />, '/treneri/uporedi')
    expect(server.calls).toEqual([])
    expect(host.textContent).toContain('coachSpace.compare.emptyTitle')
  })
})

describe('coming back after login', () => {
  function Redirect({ ready }: { ready: boolean }) { usePendingCoachRedirect(ready); return null }

  it('opens the shared profile once the app is ready, and only once', async () => {
    savePendingCoach(ANA)
    await render(<Redirect ready={false} />, '/danas')
    expect(where.path).toBe('/danas')
    act(() => root!.unmount())
    await render(<Redirect ready />, '/danas')
    expect(where.path).toBe(`/treneri/${ANA}`)
    expect(takePendingCoach()).toBeNull()
  })

  it('a private invitation goes first and the profile is forgotten', async () => {
    savePendingCoach(ANA)
    savePendingInvite('ABCD2345')
    await render(<Redirect ready={false} />, '/danas')
    expect(where.path).toBe('/danas')
    expect(peekPendingInvite()).toBe('ABCD2345')
    act(() => root!.unmount())
    // This is the single redirect coordinator used by App, not an isolated competing effect.
    await render(<Redirect ready />, '/danas')
    expect(where.path).toBe('/povezi/ABCD2345')
    expect(peekPendingInvite()).toBeNull()
    expect(takePendingCoach()).toBeNull()
  })
})
