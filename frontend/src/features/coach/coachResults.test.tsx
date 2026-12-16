// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CoachResults, ConsentPage } from './resultsApi'

const COACH = '11111111-1111-4111-8111-111111111111'
const server = vi.hoisted(() => ({ calls: [] as string[], consent: null as unknown, received: null as unknown }))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string) => {
      server.calls.push(`GET ${url}`)
      if (url === '/coach/transformation/') return { data: server.consent }
      if (url === '/coach/transformations/') return { data: server.received }
      return { data: new Blob() }
    }),
    put: vi.fn(async (url: string, body: unknown) => { server.calls.push(`PUT ${url} ${JSON.stringify(body)}`); return { data: {} } }),
    patch: vi.fn(async (url: string, body: unknown) => { server.calls.push(`PATCH ${url} ${JSON.stringify(body)}`); return { data: {} } }),
    delete: vi.fn(async (url: string) => { server.calls.push(`DELETE ${url}`); return { data: null } }),
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('./pictures', () => ({ usePictureUrl: (path: string | null) => ({ url: path ? `blob:${path}` : null, failed: false }) }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { ResultsSection, ShareResultPage, ReceivedResultsCard } = await import('./CoachResults')
const { resultChange } = await import('./resultsApi')

let root: Root | null = null
let host: HTMLDivElement

async function render(node: ReactNode, path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  root = createRoot(host)
  await act(async () => {
    root!.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}><Routes><Route path="*" element={node} /></Routes></MemoryRouter></QueryClientProvider>)
  })
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.calls = []
  host = document.createElement('div')
  document.body.appendChild(host)
  window.confirm = () => true
})

afterEach(() => {
  if (root) act(() => root!.unmount())
  root = null
  host.remove()
})

const result = (extra = {}) => ({ id: 'r1', kind: 'weight', unit: 'kg', start_value: '92.00', end_value: '85.40', change: '-6.6', weeks: 10, name: 'Marko', photos: true, ...extra })

describe('results on a coach profile', () => {
  it('shows the change with a real minus sign', () => {
    expect(resultChange('-6.6', 'kg', 'sr-Latn')).toBe('−6,6 kg')
    expect(resultChange('2', 'cm', 'en')).toBe('+2 cm')
  })

  it('shows pictures and the average when there are enough clients', async () => {
    const results: CoachResults = { items: [result()] as CoachResults['items'], distributions: [
      { service: null, goal: 'fat_loss', count: 12, median_pct: -6.5, low_pct: -8.8, high_pct: -4.2, weeks: 12, weeks_min: 9, weeks_max: 16 },
      { service: 'p1', goal: 'fat_loss', count: 10, median_pct: -6, low_pct: -8, high_pct: -4, weeks: 12, weeks_min: 9, weeks_max: 16 },
    ] }
    await render(<ResultsSection results={results} signedIn />)
    expect(host.textContent).toContain('−6,6 kg')
    expect(host.textContent).toContain('Marko')
    expect(host.querySelectorAll('img')).toHaveLength(2)
    // Coach-wide spread by goal (a package's own spread belongs to the projection card).
    expect(host.textContent).toContain('coachSpace.results.spread(−8,8 %,−4,2 %,12,−6,5 %)')
    expect(host.textContent).toContain('coachSpace.results.bias')
    expect(host.querySelectorAll('li.bg-brand-soft')).toHaveLength(1)
  })

  it('without consent to the name says "Client", and nothing at all without results', async () => {
    await render(<ResultsSection results={{ items: [result({ name: null, photos: false })] as CoachResults['items'], distributions: [] }} signedIn={false} />)
    expect(host.textContent).toContain('coachSpace.results.anonymous')
    expect(host.querySelectorAll('img')).toHaveLength(0)
    expect(host.textContent).toContain('coachSpace.results.noteSignedOut')
    act(() => root!.unmount())
    await render(<ResultsSection results={{ items: [], distributions: [] }} signedIn />)
    expect(host.textContent).toBe('')
  })
})

describe('the client shares his result', () => {
  const page = (extra: Partial<ConsentPage> = {}): ConsentPage => ({
    eligible: true,
    options: [{ kind: 'weight', unit: 'kg', start_value: '92.00', end_value: '85.40', start_date: '2026-10-06', end_date: '2026-12-13', change: '-6.6' }],
    consent: null,
    photos: [{ id: 'p1', taken_on: '2026-10-17', pose: 'front' }, { id: 'p2', taken_on: '2026-12-13', pose: 'front' }],
    ...extra,
  })

  it('sends only the choices: kind, name and pictures, never the numbers', async () => {
    server.consent = page()
    await render(<ShareResultPage />, `/trener/rezultat?trener=${COACH}`)
    expect(host.textContent).toContain('−6,6 kg')
    await act(async () => { (host.querySelector('input[type="checkbox"]') as HTMLInputElement).click() })
    const [before, after] = host.querySelectorAll('select')
    await act(async () => {
      before.value = 'p1'; before.dispatchEvent(new Event('change', { bubbles: true }))
      after.value = 'p2'; after.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const agree = [...host.querySelectorAll('button')].find((b) => b.textContent === 'coachSpace.results.agree')!
    await act(async () => { agree.click() })
    expect(server.calls.find((c) => c.startsWith('PUT'))).toBe(
      `PUT /coach/transformation/ {"coach":"${COACH}","kind":"weight","show_name":true,"before_photo":"p1","after_photo":"p2"}`)
  })

  it('one picture alone cannot be saved', async () => {
    server.consent = page()
    await render(<ShareResultPage />, `/trener/rezultat?trener=${COACH}`)
    const [before] = host.querySelectorAll('select')
    await act(async () => { before.value = 'p1'; before.dispatchEvent(new Event('change', { bubbles: true })) })
    const agree = [...host.querySelectorAll('button')].find((b) => b.textContent === 'coachSpace.results.agree') as HTMLButtonElement
    expect(agree.disabled).toBe(true)
    expect(host.textContent).toContain('coachSpace.results.bothPhotos')
  })

  it('can withdraw at any time', async () => {
    server.consent = page({ consent: { ...result(), show_name: true, featured: true, start_date: '2026-10-06', end_date: '2026-12-13', before_photo: null, after_photo: null } as ConsentPage['consent'] })
    await render(<ShareResultPage />, `/trener/rezultat?trener=${COACH}`)
    const withdraw = [...host.querySelectorAll('button')].find((b) => b.textContent === 'coachSpace.results.withdraw')!
    await act(async () => { withdraw.click() })
    expect(server.calls.some((c) => c.startsWith('DELETE /coach/transformation/'))).toBe(true)
  })

  it('before 14 days together explains when it becomes possible', async () => {
    server.consent = page({ eligible: false, options: [] })
    await render(<ShareResultPage />, `/trener/rezultat?trener=${COACH}`)
    expect(host.textContent).toContain('coachSpace.results.notYet')
    expect(server.calls.some((c) => c.startsWith('PUT'))).toBe(false)
  })
})

describe('after the collaboration or the listing ended', () => {
  it('only withdrawing is offered', async () => {
    server.consent = { eligible: false, options: [], photos: [],
      consent: { ...result(), show_name: true, featured: true, start_date: '2026-10-06', end_date: '2026-12-13', before_photo: null, after_photo: null } }
    await render(<ShareResultPage />, `/trener/rezultat?trener=${COACH}`)
    const labels = [...host.querySelectorAll('button')].map((b) => b.textContent)
    expect(labels).toContain('coachSpace.results.withdraw')
    expect(labels).not.toContain('common.save')
    expect(host.textContent).toContain('coachSpace.results.onlyWithdraw')
  })
})

describe('result pictures', () => {
  it('ask again when the client changed the result', async () => {
    const { resultPhotoPath } = await import('./resultsApi')
    expect(resultPhotoPath('r1', 'after', 1765800000)).toBe('/coach/transformations/r1/photo/after/?v=1765800000')
    await render(<ResultsSection results={{ items: [result({ version: 7 })] as CoachResults['items'], distributions: [] }} signedIn />)
    expect(host.querySelector('img')!.getAttribute('src')).toBe('blob:/coach/transformations/r1/photo/before/?v=7')
  })
})

describe('the coach chooses what shows', () => {
  it('features a result, and stops at the limit', async () => {
    const item = (id: string, featured: boolean) => ({ ...result({ id }), show_name: true, featured, start_date: '', end_date: '', before_photo: null, after_photo: null, client: `K ${id}` })
    server.received = { items: [item('a', false), item('b', true)], max_featured: 1 }
    await render(<ReceivedResultsCard />)
    const boxes = host.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')
    expect(boxes[0].disabled).toBe(true)  // the limit is reached
    await act(async () => { boxes[1].click() })
    expect(server.calls.find((c) => c.startsWith('PATCH'))).toBe('PATCH /coach/transformations/b/ {"featured":false}')
  })
})
