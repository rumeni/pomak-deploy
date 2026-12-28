// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const request = (i: number) => ({
  id: `r${i}`, status: 'pending', message: `Poruka ${i}`, created_at: '2026-12-01T10:00:00Z', responded_at: null,
  share_measurements: i === 1, share_nutrition: false, share_readiness: false, coach_sets_nutrition: false,
  coach: { id: 'coach', name: 'Ana' }, client: { id: `c${i}`, name: `Vežbač ${i}` },
})

const calls = vi.hoisted(() => [] as unknown[])

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string, config?: { params?: { after?: string } }) => {
      calls.push(config?.params ?? null)
      if (url !== '/coach/requests/') throw new Error(`unexpected GET ${url}`)
      return config?.params?.after === 'r1'
        ? { data: { results: [request(2)], next: null, count: null } }
        : { data: { results: [request(1)], next: 'r1', count: 2 } }
    }),
    post: vi.fn(),
  },
  errorMessage: () => 'Neuspelo.',
}))
// The overview's own data: a cached dashboard that still says "no requests".
vi.mock('./api', () => ({
  useCoachDashboard: () => ({ data: { role: 'coach', clients: [], invitations: [], connection_requests: 0 } }),
  useCoachTasks: () => ({ data: [], isLoading: false, isError: false }),
  useTaskAction: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}))
vi.mock('./TaskSettingsSheet', () => ({ TaskSettingsSheet: () => null }))
vi.mock('./SpaceSwitch', () => ({ CoachHeader: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: { count?: number }) => (o?.count != null ? `${key}:${o.count}` : key), i18n: { language: 'sr' } }),
}))

const { CoachHomePage } = await import('./CoachHomePage')

let root: Root
let host: HTMLDivElement

async function settle() {
  for (let i = 0; i < 15; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  calls.length = 0
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(<QueryClientProvider client={client}><MemoryRouter><CoachHomePage /></MemoryRouter></QueryClientProvider>)
  })
  await settle()
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('requests from the directory on the coach overview', () => {
  it('show up even when the cached overview count says there are none', () => {
    expect(host.textContent).toContain('Vežbač 1')
    expect(host.textContent).toContain('coachSpace.directory.requestsTitle:2')
  })

  it('every page can be reached', async () => {
    const more = [...host.querySelectorAll('button')].find((b) => b.textContent === 'coachSpace.directory.moreRequests')!
    await act(async () => { more.click() })
    await settle()
    expect(calls).toContainEqual({ after: 'r1' })
    expect(host.textContent).toContain('Vežbač 2')
    expect([...host.querySelectorAll('button')].some((b) => b.textContent === 'coachSpace.directory.moreRequests')).toBe(false)
  })
})
