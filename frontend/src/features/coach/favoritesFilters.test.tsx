// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Directory, DirectoryCoach } from './directoryApi'

const server = vi.hoisted(() => ({ calls: [] as string[], fail: false }))

vi.mock('../../lib/api', () => ({
  api: {
    put: vi.fn(async (url: string) => { server.calls.push(`PUT ${url}`); if (server.fail) throw new Error('offline'); return { data: { favorite: true } } }),
    delete: vi.fn(async (url: string) => { server.calls.push(`DELETE ${url}`); if (server.fail) throw new Error('offline'); return { data: null } }),
    get: vi.fn(async () => new Promise(() => {})),  // refetches never settle: the cache shows what the mutation set
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join(',')})` : key), i18n: { language: 'sr' } }),
}))

const { FavoriteButton } = await import('./FavoriteButton')
const { AvailabilityBadge } = await import('./AvailabilityBadge')
const { DirectoryFilterSheet } = await import('./DirectoryFilterSheet')
const { activeCount, advancedQuery, NO_ADVANCED } = await import('./filterModel')

let root: Root
let host: HTMLDivElement

async function settle() {
  for (let i = 0; i < 8; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

function coach(id: string, extra: Partial<DirectoryCoach> = {}): DirectoryCoach {
  return { id, name: id, years_experience: 3, specialties: [], qualifications: '', bio: '', work_mode: 'online', gym_name: '', city: '', photo: null,
    accepting_clients: true, favorite: false, ...extra } as DirectoryCoach
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.calls = []
  server.fail = false
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

async function renderWith(client: QueryClient, node: React.ReactNode) {
  root = createRoot(host)
  await act(async () => { root.render(<QueryClientProvider client={client}>{node}</QueryClientProvider>) })
}

describe('the favorite heart', () => {
  function seeded() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
    client.setQueryData<Directory>(['coach-directory', { q: '' }], { coaches: [coach('ana'), coach('bojan')], cities: [], specialties: [] })
    client.setQueryData(['coach-directory', 'coach', 'ana'], { coach: coach('ana'), request: null, blocked: null })
    client.setQueryData(['coach-favorites', { q: '', sort: 'added' }], { coaches: [{ ...coach('ana', { favorite: true }), saved_at: '' }], max: 100 })
    return client
  }

  it('one tap marks the coach in every list and on his profile at once', async () => {
    const client = seeded()
    await renderWith(client, <FavoriteButton coachId="ana" name="Ana" favorite={false} />)
    // The name read out starts with the word shown on the button.
    expect(host.querySelector('button')!.textContent).toBe('coachSpace.favorites.saveShort')
    expect(host.querySelector('button')!.getAttribute('aria-label')).toBe('coachSpace.favorites.saveAria(Ana)')
    expect(host.querySelector('button')!.getAttribute('aria-pressed')).toBe('false')
    await act(async () => { host.querySelector('button')!.click() })
    await settle()
    expect(server.calls).toEqual(['PUT /coach/favorites/ana/'])
    const list = client.getQueryData<Directory>(['coach-directory', { q: '' }])!
    expect(list.coaches.map((c) => [c.id, c.favorite])).toEqual([['ana', true], ['bojan', false]])
    expect(client.getQueryData<{ coach: DirectoryCoach }>(['coach-directory', 'coach', 'ana'])!.coach.favorite).toBe(true)
  })

  it('removing drops the coach from the favorites list; a refused change is put back', async () => {
    const client = seeded()
    server.fail = true
    await renderWith(client, <FavoriteButton coachId="ana" name="Ana" favorite />)
    expect(host.querySelector('button')!.textContent).toBe('coachSpace.favorites.saved')
    expect(host.querySelector('button')!.getAttribute('aria-label')).toBe('coachSpace.favorites.savedAria(Ana)')
    expect(host.querySelector('button')!.getAttribute('aria-pressed')).toBe('true')
    await act(async () => { host.querySelector('button')!.click() })
    await settle()
    expect(server.calls).toEqual(['DELETE /coach/favorites/ana/'])
    // The server refused: the heart is back everywhere.
    const list = client.getQueryData<Directory>(['coach-directory', { q: '' }])!
    expect(list.coaches.find((c) => c.id === 'ana')!.favorite).toBe(true)
    expect(client.getQueryData<{ coaches: DirectoryCoach[] }>(['coach-favorites', { q: '', sort: 'added' }])!.coaches.map((c) => c.id)).toEqual(['ana'])
  })
})

describe('advanced filters', () => {
  it('send prices only with a unit, as plain amounts', () => {
    expect(advancedQuery({ ...NO_ADVANCED, price_min: '1.000' })).toMatchObject({ price_min: undefined, price_unit: undefined, currency: undefined })
    expect(advancedQuery({ ...NO_ADVANCED, price_unit: 'per_session', price_min: '1.000', price_max: '2.500,50' }))
      .toMatchObject({ price_unit: 'per_session', currency: 'RSD', price_min: '1000', price_max: '2500.5' })
    expect(activeCount({ ...NO_ADVANCED, service: 'group', accepting: '1' })).toBe(2)
  })

  it('the sheet applies kinds, a price range and switches; a reversed range cannot be applied', async () => {
    const applied = vi.fn()
    await renderWith(new QueryClient(), <DirectoryFilterSheet value={NO_ADVANCED} onApply={applied} onClose={() => {}} />)
    const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!
    await act(async () => { button('coachSpace.pricing.category_group').click() })
    const select = host.querySelector('select')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, 'per_session')
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const [min, max] = [...host.querySelectorAll<HTMLInputElement>('input[inputmode=decimal]')]
    const type = async (el: HTMLInputElement, v: string) => act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await type(min, '3000')
    await type(max, '1000')
    expect(host.textContent).toContain('coachSpace.filters.rangeError')
    expect(button('coachSpace.filters.apply').disabled).toBe(true)
    await type(max, '5.000')
    await act(async () => { [...host.querySelectorAll('[role=switch]')][1].dispatchEvent(new MouseEvent('click', { bubbles: true })) })
    await act(async () => { button('coachSpace.filters.apply').click() })
    expect(applied).toHaveBeenCalledWith(expect.objectContaining({ service: 'group', price_unit: 'per_session', price_min: '3000', price_max: '5.000', accepting: '1' }))
  })
})

describe('availability', () => {
  it('says how open the coach is, and reads older servers', async () => {
    await renderWith(new QueryClient(), (
      <>
        <AvailabilityBadge coach={{ availability: { status: 'limited', open_spots: 2, note: 'Od marta' } }} withNote />
        <AvailabilityBadge coach={{ availability: { status: 'waitlist', open_spots: null, note: '' } }} />
        <AvailabilityBadge coach={{ accepting_clients: false }} />
      </>
    ))
    const text = host.textContent ?? ''
    expect(text).toContain('coachSpace.availability.spotsLeft(2)')
    expect(text).toContain('Od marta')
    expect(text).toContain('coachSpace.availability.status_waitlist')
    expect(text).toContain('coachSpace.availability.status_closed')
  })
})
