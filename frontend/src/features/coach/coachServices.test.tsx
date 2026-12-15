// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CoachService } from './pricing'

const server = vi.hoisted(() => ({ services: [] as unknown[], posts: [] as { url: string; body: Record<string, unknown> }[], gets: 0, refuseOrder: false }))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url === '/coach/services/') { server.gets += 1; return { data: server.services } }
      throw new Error(`unexpected GET ${url}`)
    }),
    post: vi.fn(async (url: string, body: Record<string, unknown>) => {
      server.posts.push({ url, body })
      return { data: { ...body, position: 0 } }
    }),
    put: vi.fn(async (url: string) => {
      if (url === '/coach/services/order/' && server.refuseOrder) throw new Error('The list changed meanwhile.')
      throw new Error(`unexpected PUT ${url}`)
    }),
    delete: vi.fn(),
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))
vi.mock('../../lib/format', async (original) => ({ ...(await original<object>()), getFormatLocale: () => 'sr-Latn-RS' }))

const { CoachServicesPage, ServiceEditorPage } = await import('./CoachServicesPage')
const { PriceList } = await import('./PriceList')

let root: Root
let host: HTMLDivElement

async function settle() {
  for (let i = 0; i < 12; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

async function render(node: React.ReactNode, path = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  root = createRoot(host)
  await act(async () => {
    root.render(<QueryClientProvider client={client}><MemoryRouter initialEntries={[path]}>{node}</MemoryRouter></QueryClientProvider>)
  })
  await settle()
}

async function type(selector: string, value: string) {
  const el = host.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!
  const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.services = []
  server.posts = []
  server.gets = 0
  server.refuseOrder = false
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('adding a service', () => {
  it('a package: ten sessions per package by default, "15.000" read as fifteen thousand, previewed per session', async () => {
    await render(<Routes><Route path="/trener/cenovnik/nova" element={<ServiceEditorPage />} /></Routes>, '/trener/cenovnik/nova')
    await type('select', 'package')
    await type('input[name=service-name]', '10 treninga')
    await type('input[name=service-price]', '15.000')
    // The live preview shows the package's price per session.
    expect(host.textContent).toMatch(/coachSpace\.pricing\.perSession\(1\.500\sRSD\)/)
    await act(async () => { button('common.save')!.click() })
    await settle()
    expect(server.posts).toHaveLength(1)
    expect(server.posts[0].url).toBe('/coach/services/')
    expect(server.posts[0].body).toEqual(expect.objectContaining({
      category: 'package', name: '10 treninga', price: '15000', price_type: 'fixed', currency: 'RSD',
      billing_period: 'per_package', sessions_count: 10, visible: true,
    }))
    expect(typeof server.posts[0].body.id).toBe('string')
  })

  it('price on request hides the amount and sends none; nothing is sent while the name is empty', async () => {
    await render(<Routes><Route path="/trener/cenovnik/nova" element={<ServiceEditorPage />} /></Routes>, '/trener/cenovnik/nova')
    await act(async () => { button('coachSpace.pricing.type_on_request')!.click() })
    expect(host.querySelector('input[name=service-price]')).toBeNull()
    await act(async () => { button('common.save')!.click() })
    expect(host.textContent).toContain('coachSpace.pricing.errors.name')
    expect(server.posts).toHaveLength(0)
    await type('input[name=service-name]', 'Konsultacija')
    await act(async () => { button('common.save')!.click() })
    await settle()
    expect(server.posts[0].body).toEqual(expect.objectContaining({ price_type: 'on_request', price: null }))
  })
})

describe('the public price list', () => {
  const service = (extra: Partial<CoachService>): CoachService => ({
    id: 's', category: 'individual', name: 'S', description: '', price_type: 'fixed', price: '2000.00', currency: 'RSD',
    billing_period: 'per_session', duration_minutes: 60, sessions_count: null, free_consultation: false, ...extra,
  })

  it('groups sessions, packages and monthly services, with units, "from" and "on request"', async () => {
    await render(<PriceList services={[
      service({ id: 'a', name: 'Personalni' }),
      service({ id: 'b', name: 'Online', category: 'online_coaching', price_type: 'from', price: '49.90', currency: 'EUR', billing_period: 'monthly', duration_minutes: null, free_consultation: true }),
      service({ id: 'c', name: 'Paket 10', category: 'package', price: '15000.00', billing_period: 'per_package', sessions_count: 10 }),
      service({ id: 'd', name: 'Plan ishrane', category: 'nutrition_plan', price_type: 'on_request', price: null, billing_period: 'one_time', duration_minutes: null }),
    ]} />)
    const headings = [...host.querySelectorAll('h3')].map((h) => h.textContent)
    expect(headings).toEqual(['coachSpace.pricing.group_sessions', 'coachSpace.pricing.group_packages', 'coachSpace.pricing.group_recurring', 'coachSpace.pricing.group_one_time'])
    const text = host.textContent ?? ''
    expect(text).toMatch(/2\.000\sRSD/)
    expect(text).toMatch(/49,90\s€/)
    expect(text).toContain('coachSpace.pricing.unit_monthly')
    expect(text).toContain('coachSpace.pricing.fromShort')
    expect(text).toContain('coachSpace.pricing.onRequest')
    expect(text).toContain('coachSpace.pricing.freeConsultation')
    expect(text).toContain('coachSpace.pricing.informative')
  })

  it('shows an introductory offer with its last day', async () => {
    await render(<PriceList services={[service({ id: 'a', name: 'Personalni', intro_offer: 'Prvi mesec −20%', intro_offer_until: '2027-01-31' })]} />)
    const text = host.textContent ?? ''
    expect(text).toContain('Prvi mesec −20%')
    expect(text).toContain('coachSpace.pricing.introOfferUntilShort')
  })

  it('without services shows nothing at all', async () => {
    await render(<PriceList services={[]} />)
    expect(host.textContent).toBe('')
  })
})

describe('ordering the price list', () => {
  const row = (id: string, name: string, position: number) => ({
    id, category: 'individual', name, description: '', price_type: 'fixed', price: '2000.00', currency: 'RSD',
    billing_period: 'per_session', duration_minutes: 60, sessions_count: null, free_consultation: false, visible: true, position,
  })

  it('a refused move puts the rows back and loads the list again', async () => {
    server.services = [row('a', 'Prvi', 0), row('b', 'Drugi', 1)]
    server.refuseOrder = true
    await render(<CoachServicesPage />)
    const names = () => [...host.querySelectorAll('li p.font-semibold:not(.tabular-nums)')].map((p) => p.textContent)
    expect(names()).toEqual(['Prvi', 'Drugi'])
    const loads = server.gets
    await act(async () => { host.querySelector<HTMLButtonElement>('button[aria-label="coachSpace.pricing.moveDown(Prvi)"]')!.click() })
    await settle()
    expect(names()).toEqual(['Prvi', 'Drugi'])
    expect(server.gets).toBeGreaterThan(loads)
    expect(host.textContent).toContain('Neuspelo.')
  })
})
