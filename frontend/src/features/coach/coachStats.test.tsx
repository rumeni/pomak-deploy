// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const server = vi.hoisted(() => ({ calls: [] as string[], data: {} as Record<number, unknown> }))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string, config?: { params?: { days?: number } }) => {
      server.calls.push(`GET ${url} ${JSON.stringify(config?.params ?? {})}`)
      return { data: server.data[config?.params?.days ?? 7] }
    }),
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { CoachStatsCard, CoachStatsSummary } = await import('./CoachStats')
const { changeLabel } = await import('./statsApi')

function stats(days: number, views: number[], extra: Record<string, unknown> = {}) {
  const total = views.reduce((a, b) => a + b, 0)
  return {
    days, from: '2026-12-09', to: '2026-12-15',
    totals: { view: total, favorite: 2, compare: 1, request: 1, accepted: 0 },
    previous: { view: 4, favorite: 2, compare: 3, request: 0, accepted: 0 },
    sources: total ? [{ source: 'map', count: total - 1 }, { source: 'link', count: 1 }] : [],
    views_by_day: views.map((count, i) => ({ date: `2026-12-${String(9 + i).padStart(2, '0')}`, count })),
    ...extra,
  }
}

let root: Root | null = null
let host: HTMLDivElement

async function render(node: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  root = createRoot(host)
  await act(async () => { root!.render(<QueryClientProvider client={client}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>) })
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.calls = []
  server.data = { 7: stats(7, [0, 1, 2, 0, 3, 1, 3]), 30: stats(30, Array(30).fill(1)) }
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host.remove()
})

describe('profile statistics', () => {
  it('shows the totals with the change against the period before', async () => {
    await render(<CoachStatsCard />)
    expect(server.calls).toEqual(['GET /coach/stats/ {"days":7}'])
    const text = host.textContent ?? ''
    expect(text).toContain('coachSpace.profileStats.kind_view10+6')
    // Comparing coaches is gone from the app, so old counts of it are not shown.
    expect(text).not.toContain('kind_compare')
    expect(text).toContain('coachSpace.profileStats.kind_favorite2coachSpace')  // unchanged: no label
    expect(host.querySelectorAll('ol li')).toHaveLength(7)
    expect(text).toContain('coachSpace.profileStats.source_map')
    expect(text).toContain('coachSpace.profileStats.privacy')
  })

  it('switches to the last 30 days', async () => {
    await render(<CoachStatsCard />)
    const month = [...host.querySelectorAll('[role="tab"]')].find((b) => b.textContent?.includes('30')) as HTMLButtonElement
    await act(async () => { month.click() })
    for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
    expect(server.calls.at(-1)).toBe('GET /coach/stats/ {"days":30}')
    expect(month.getAttribute('aria-selected')).toBe('true')
    expect(host.querySelectorAll('ol li')).toHaveLength(30)
  })

  it('without views says how to get them', async () => {
    server.data[7] = stats(7, [0, 0, 0, 0, 0, 0, 0])
    await render(<CoachStatsCard />)
    expect(host.textContent).toContain('coachSpace.profileStats.empty')
    expect(host.querySelector('ol')).toBeNull()
  })

  it('the coach home shows one line leading to the card', async () => {
    await render(<CoachStatsSummary />)
    expect(host.querySelector('a')!.getAttribute('href')).toBe('/trener/profil#statistika')
    expect(host.textContent).toContain('coachSpace.profileStats.homeLine(10,1)')
  })

  it('labels a change, or nothing when it is the same', () => {
    expect(changeLabel(5, 2)).toBe('+3')
    expect(changeLabel(2, 5)).toBe('−3')
    expect(changeLabel(4, 4)).toBeNull()
  })
})
