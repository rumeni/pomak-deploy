// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AxiosError, AxiosHeaders } from 'axios'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({
  preview: null as null | (() => unknown),
  connect: null as null | ((body: Record<string, unknown>) => unknown),
  gets: [] as string[],
  posts: [] as Record<string, unknown>[],
  me: { profile: { is_coach: false } },
}))

function failure(status: number, data: unknown) {
  return new AxiosError('x', 'ERR', undefined, undefined, { status, data, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } })
}

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string, config?: { params?: { code?: string } }) => {
      server.gets.push(`${url}?${config?.params?.code ?? ''}`)
      if (url === '/coach/invitations/preview/') return { data: server.preview!() }
      throw new Error(`unexpected GET ${url}`)
    }),
    post: vi.fn(async (url: string, body: Record<string, unknown>) => {
      if (url !== '/coach/connect/') throw new Error(`unexpected POST ${url}`)
      server.posts.push(body)
      return { data: server.connect!(body) }
    }),
  },
  errorMessage: (error: AxiosError) => (error.response?.data as { detail?: string; code?: string })?.detail ?? 'server-error',
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: server.me }) }))
vi.mock('./CoachHomePage', () => ({ CoachHomePage: () => null }))
vi.mock('./CoachPage', () => ({ CoachPage: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: { name?: string; count?: number }) => [key, o?.name, o?.count].filter((v) => v != null && v !== '').join(':'),
  }),
}))

const { InviteLinkLoggedOut, InviteLinkPage, RememberInviteLink } = await import('./CoachRoutes')
const { usePendingInviteRedirect } = await import('./pendingInvite')
const { peekPendingInvite, savePendingInvite } = await import('./workspace')

const coach = {
  id: 'coach-1', name: 'Marko Trener', years_experience: 6, specialties: ['strength'], qualifications: '', bio: 'Snaga i tehnika.',
  work_mode: 'in_person', gym_name: '', city: 'Beograd', address: '', photo: null, rating: { average: 4.8, count: 12 },
}
const preview = (extra: object = {}) => ({ coach, expires_at: '2026-12-10T10:00:00Z', already_connected: false, current_coach: null, ...extra })

let root: Root
let host: HTMLDivElement

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname + location.search}</p>
}

function LinkSwitch() {
  const navigate = useNavigate()
  return <button type="button" onClick={() => navigate('/povezi/EFGH6789')}>New invite</button>
}

function Redirector() {
  usePendingInviteRedirect(true)
  return <Where />
}

async function settle() {
  for (let i = 0; i < 12; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

async function open(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/povezi/:code" element={<><InviteLinkPage /><LinkSwitch /></>} />
            <Route path="/odjavljen/:code" element={<InviteLinkLoggedOut />} />
            <Route path="/posle-prijave" element={<Redirector />} />
            <Route path="*" element={<Where />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await settle()
}

const text = () => host.textContent ?? ''
const where = () => host.querySelector('[data-testid="where"]')?.textContent
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === label)!

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.preview = () => preview()
  server.connect = () => ({ id: 'conn', coach: { id: coach.id, name: coach.name } })
  server.gets = []
  server.posts = []
  server.me = { profile: { is_coach: false } }
  localStorage.clear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('accepting an invitation', () => {
  it('shows who invites and connects only after the explicit yes', async () => {
    await open('/povezi/abcd-2345')
    expect(server.gets).toEqual(['/coach/invitations/preview/?ABCD2345'])
    expect(text()).toContain('Marko Trener')
    expect(text()).toContain('4,8')
    expect(text()).toContain('coachSpace.reviews.count:12')
    expect(text()).toContain('coachSpace.specialty.strength')
    expect(server.posts).toEqual([])
    await act(async () => button('coachSpace.join.confirm').click())
    await settle()
    expect(server.posts).toEqual([{ code: 'ABCD2345', share_measurements: false, share_nutrition: false, share_readiness: false, coach_sets_nutrition: false }])
    expect(text()).toContain('coachSpace.join.successTitle')
    expect(text()).toContain('coachSpace.join.successText:Marko Trener')
    await act(async () => button('coachSpace.join.toCoach').click())
    expect(where()).toBe('/trener')
  })

  it('sends what the client chose to share', async () => {
    await open('/povezi/ABCD2345')
    const box = host.querySelector<HTMLInputElement>('details input[type="checkbox"]')!
    await act(async () => box.click())
    await act(async () => button('coachSpace.join.confirm').click())
    await settle()
    expect(server.posts[0]).toMatchObject({ share_measurements: true, share_nutrition: false })
  })

  it('"not now" connects nobody', async () => {
    await open('/povezi/ABCD2345')
    await act(async () => button('coachSpace.join.decline').click())
    expect(server.posts).toEqual([])
    expect(where()).toBe('/trener')
  })

  it.each(['expired', 'used', 'revoked', 'invalid'] as const)('a %s invitation says so and offers another way', async (reason) => {
    server.preview = () => { throw failure(400, { code: 'x', reason }) }
    await open('/povezi/ABCD2345')
    expect(text()).toContain(`coachSpace.join.problem_${reason}`)
    expect(host.querySelector('[role="alert"]')).not.toBeNull()
    await act(async () => button('coachSpace.join.scanAgain').click())
    expect(where()).toBe('/trener?povezi=skener')
  })

  it('a code typed wrong offers typing another', async () => {
    server.preview = () => { throw failure(400, { code: 'x', reason: 'invalid' }) }
    await open('/povezi/ABCD2345')
    await act(async () => button('coachSpace.join.typeOther').click())
    expect(where()).toBe('/trener?povezi=kod')
  })

  it('a malformed link is not even looked up', async () => {
    await open('/povezi/not-a-code!')
    expect(server.gets).toEqual([])
    expect(text()).toContain('coachSpace.join.problem_invalid')
  })

  it('too many attempts show the server’s wait', async () => {
    server.preview = () => { throw failure(429, { detail: 'Pokušaj ponovo za 12 min.' }) }
    await open('/povezi/ABCD2345')
    expect(text()).toContain('coachSpace.join.problem_throttled')
    expect(text()).toContain('Pokušaj ponovo za 12 min.')
  })

  it('already working with this coach', async () => {
    server.preview = () => preview({ already_connected: true })
    await open('/povezi/ABCD2345')
    expect(text()).toContain('coachSpace.join.problem_already_connected')
    expect(host.querySelector('button')?.textContent).not.toBe('coachSpace.join.confirm')
  })

  it('another coach now: first end that collaboration', async () => {
    server.preview = () => preview({ current_coach: { name: 'Drugi Trener' } })
    await open('/povezi/ABCD2345')
    expect(text()).toContain('coachSpace.join.problem_has_coachText:Drugi Trener')
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === 'coachSpace.join.confirm')).toBe(false)
  })

  it('someone else was faster: the invitation is used', async () => {
    server.connect = () => { throw failure(400, { code: 'x', reason: 'used' }) }
    await open('/povezi/ABCD2345')
    await act(async () => button('coachSpace.join.confirm').click())
    await settle()
    expect(text()).toContain('coachSpace.join.problem_used')
  })

  it('clears an old error and sharing choices when a replacement link arrives', async () => {
    server.connect = () => { throw failure(400, { code: 'x', reason: 'used' }) }
    await open('/povezi/ABCD2345')
    await act(async () => host.querySelector<HTMLInputElement>('details input[type="checkbox"]')!.click())
    await act(async () => button('coachSpace.join.confirm').click())
    await settle()
    expect(text()).toContain('coachSpace.join.problem_used')
    server.preview = () => preview({ coach: { ...coach, id: 'coach-2', name: 'New Coach' } })
    server.connect = () => ({ id: 'new-conn', coach: { id: 'coach-2', name: 'New Coach' } })
    await act(async () => button('New invite').click())
    await settle()
    expect(text()).not.toContain('coachSpace.join.problem_used')
    expect(text()).toContain('New Coach')
    expect(host.querySelector<HTMLInputElement>('details input[type="checkbox"]')!.checked).toBe(false)
    await act(async () => button('coachSpace.join.confirm').click())
    await settle()
    expect(server.posts.at(-1)).toMatchObject({ code: 'EFGH6789', share_measurements: false })
  })

  it('never carries a success screen into an unaccepted deep link', async () => {
    await open('/povezi/ABCD2345')
    await act(async () => button('coachSpace.join.confirm').click())
    await settle()
    expect(text()).toContain('coachSpace.join.successTitle')
    server.preview = () => preview({ coach: { ...coach, id: 'coach-2', name: 'New Coach' } })
    await act(async () => button('New invite').click())
    await settle()
    expect(text()).not.toContain('coachSpace.join.successTitle')
    expect(button('coachSpace.join.confirm')).toBeDefined()
    expect(server.posts).toHaveLength(1)
  })

  it('a coach account cannot accept', async () => {
    server.me = { profile: { is_coach: true } }
    await open('/povezi/ABCD2345')
    expect(text()).toContain('coachSpace.connect.coachOpenedInvite')
    expect(server.gets).toEqual([])
  })

  it('opening it uses up the invitation kept from before login', async () => {
    savePendingInvite('ABCD2345')
    await open('/povezi/ABCD2345')
    expect(peekPendingInvite()).toBeNull()
  })
})

describe('an invitation opened before logging in', () => {
  it('is kept and the client goes to sign up', async () => {
    await open('/odjavljen/abcd-2345')
    expect(where()).toBe('/registracija')
    expect(peekPendingInvite()).toBe('ABCD2345')
  })

  it('a broken link goes to login and keeps nothing', async () => {
    await open('/odjavljen/nope')
    expect(where()).toBe('/prijava')
    expect(peekPendingInvite()).toBeNull()
  })

  it('continues by itself after sign-up and onboarding', async () => {
    savePendingInvite('ABCD2345')
    await open('/posle-prijave')
    // Straight on the confirmation screen, without opening the link again.
    expect(server.gets).toEqual(['/coach/invitations/preview/?ABCD2345'])
    expect(text()).toContain('coachSpace.join.confirm')
    // Once.
    expect(peekPendingInvite()).toBeNull()
  })

  it('is kept when opened during email confirmation or onboarding', async () => {
    // Those screens replace every route; only the keeper runs.
    await act(async () => {
      root.render(<MemoryRouter initialEntries={['/povezi/abcd-2345']}><RememberInviteLink /></MemoryRouter>)
    })
    expect(peekPendingInvite()).toBe('ABCD2345')
  })
})
