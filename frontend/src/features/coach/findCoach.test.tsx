// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setFormatLocale } from '../../lib/format'

// A tiny fake server: listed coaches, one public card, its reviews.
const server = vi.hoisted(() => ({
  page: null as unknown as Record<string, unknown>,
  reviews: null as unknown as Record<string, unknown>,
  emptyDirectory: false,
  failDirectory: false,
  sameVenue: false,
  unavailableProfile: false,
  posts: [] as { url: string; body: unknown }[],
  puts: [] as { url: string; body: unknown }[],
  deletes: [] as string[],
  gets: [] as { url: string; params: Record<string, unknown> | undefined }[],
}))

const coach = vi.hoisted(() => ({
  id: 'coach-1', name: 'Ana Trener', years_experience: 6, specialties: ['strength'], qualifications: '',
  bio: 'Snaga i tehnika.', work_mode: 'in_person', gym_name: 'Teretana Pomak', city: 'Novi Sad', photo: null,
  accepting_clients: true, rating: { average: 4.8, count: 12 },
}))
const second = vi.hoisted(() => ({
  id: 'coach-2', name: 'Bojan Snaga', years_experience: 3, specialties: [], qualifications: '', bio: '',
  work_mode: 'both', gym_name: 'Gym 2', city: 'Novi Sad', photo: null, accepting_clients: true, rating: { average: null, count: 0 },
}))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string, options?: { params?: Record<string, unknown> }) => {
      server.gets.push({ url, params: options?.params })
      if (url === '/coach/directory/') {
        if (server.failDirectory) throw new Error('Directory unavailable')
        const params = options?.params ?? {}
        const near = params.lat !== undefined ? { distance_km: 0.5 } : {}
        return { data: { cities: ['Novi Sad'], specialties: ['strength'], truncated: false, coaches: server.emptyDirectory ? [] : [
          { ...coach, location: { lat: 45.255, lon: 19.845 }, ...near },
          { ...second, location: server.sameVenue ? { lat: 45.255, lon: 19.845 } : { lat: 45.2551, lon: 19.8451 }, ...near },
        ] } }
      }
      if (url === '/coach/directory/coach-1/') {
        if (server.unavailableProfile) throw new Error('Not found')
        return { data: server.page }
      }
      if (url === '/coach/directory/coach-1/reviews/') return { data: server.reviews }
      throw new Error(`unexpected GET ${url}`)
    }),
    post: vi.fn(async (url: string, body: unknown) => {
      server.posts.push({ url, body })
      if (url === '/coach/requests/') {
        const request = { id: 'r1', status: 'pending', message: (body as { message: string }).message, created_at: '2026-12-01T10:00:00Z', responded_at: null, coach: { id: 'coach-1', name: 'Ana Trener' }, client: { id: 'me', name: 'Marko' } }
        server.page = { coach, request, blocked: null }
        return { data: request }
      }
      if (url === '/coach/requests/r1/cancel/') {
        server.page = { coach, request: null, blocked: null }
        return { data: {} }
      }
      throw new Error(`unexpected POST ${url}`)
    }),
    put: vi.fn(async (url: string, body: { rating: number; text: string }) => {
      server.puts.push({ url, body })
      const mine = { id: 'rev-me', rating: body.rating, text: body.text, author: 'Marko', created_at: '2026-12-09T10:00:00Z', updated_at: '2026-12-09T10:00:00Z', mine: true, verified: true, reply: '', replied_at: null, hidden: false }
      server.reviews = { ...server.reviews, mine, average: body.rating, count: 1 }
      return { data: server.reviews }
    }),
    delete: vi.fn(async (url: string) => {
      server.deletes.push(url)
      server.reviews = { ...server.reviews, mine: null, average: null, count: 0 }
      return { data: server.reviews }
    }),
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('./pictures', () => ({ usePictureUrl: () => ({ url: null, failed: false }), coachPhotoPath: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string, o?: Record<string, unknown>) => (o ? `${key}(${Object.values(o).join('|')})` : key), i18n: { language: 'sr' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))
vi.mock('./geo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./geo')>()
  return { ...actual, currentPoint: vi.fn() }
})

// MapLibre without WebGL: camera events, projection and markers are modelled explicitly.
const camera = vi.hoisted(() => ({
  center: [0, 0] as [number, number],
  zoom: 6,
  bounds: { s: 45.2, w: 19.7, n: 45.3, e: 19.9 },
  handlers: new Map<string, (e?: unknown) => void>(),
  markers: [] as { el: HTMLElement; lngLat: [number, number] }[],
  flights: [] as { center: [number, number]; zoom: number }[],
  fits: [] as unknown[],
  fail: false,
  container: null as HTMLElement | null,
}))
vi.mock('maplibre-gl', () => ({
  Map: class {
    touchZoomRotate = { disableRotation: vi.fn() }
    keyboard = { disableRotation: vi.fn() }
    constructor(options: { center: [number, number]; zoom: number; container: HTMLElement }) {
      if (camera.fail) throw new Error('WebGL unavailable')
      camera.container = options.container
      camera.center = options.center
      camera.zoom = options.zoom
      camera.handlers.clear()
    }
    on(event: string, fn: (e?: unknown) => void) {
      camera.handlers.set(event, fn)
      if (event === 'load') queueMicrotask(() => fn())
      return this
    }
    getContainer() { return camera.container }
    getCenter() { return { lng: camera.center[0], lat: camera.center[1] } }
    getZoom() { return camera.zoom }
    getBounds() { const b = camera.bounds; return { getSouth: () => b.s, getWest: () => b.w, getNorth: () => b.n, getEast: () => b.e } }
    // All pins land near the top-left corner of a 0x0 test canvas (inside the 40px margin).
    project([lng, lat]: [number, number]) { return { x: (lng - 19.845) * 1000, y: (45.255 - lat) * 1000 } }
    unproject([x, y]: [number, number]) { return { lng: 19.845 + x / 1000, lat: 45.255 - y / 1000 } }
    resize() {}
    remove() { camera.handlers.clear() }
    setStyle() {}
    getStyle() { return { layers: [] } }
    setLayoutProperty() {}
    isStyleLoaded() { return true }
    flyTo(options: { center: [number, number]; zoom: number }) { camera.flights.push(options); camera.center = options.center; camera.zoom = options.zoom }
    easeTo(options: { zoom?: number; center?: [number, number] }) { camera.flights.push(options as never); if (options.center) camera.center = options.center; if (options.zoom) camera.zoom = options.zoom }
    fitBounds(bounds: unknown) { camera.fits.push(bounds) }
  },
  Marker: class {
    el: HTMLElement
    lngLat: [number, number] = [0, 0]
    constructor(options: { element: HTMLElement }) { this.el = options.element }
    setLngLat(p: [number, number]) { this.lngLat = p; return this }
    addTo() { camera.container?.appendChild(this.el); camera.markers.push({ el: this.el, lngLat: this.lngLat }); return this }
    getElement() { return this.el }
    remove() { this.el.remove() }
  },
}))
const { CoachPublicPage, FindCoachPage, CoachPreviewList } = await import('./FindCoach')
const { PublicVenuePicker } = await import('./CoachProfilePage')
const { currentPoint } = await import('./geo')

let root: Root
let host: HTMLDivElement

async function settle() {
  for (let i = 0; i < 15; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

async function mount(entry = '/treneri/coach-1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  root = createRoot(host)
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[entry]}>
          <Routes><Route path="/trener" element={<CoachPreviewList />} /><Route path="/treneri" element={<FindCoachPage />} /><Route path="/treneri/:id" element={<CoachPublicPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await settle()
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
const sortSelect = () => host.querySelector('select[aria-label="coachSpace.discovery.sortLabel"]') as HTMLSelectElement
const chooseOrder = async (value: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sortSelect(), value)
    sortSelect().dispatchEvent(new Event('change', { bubbles: true }))
  })
}
const byLabel = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
const directoryCalls = () => server.gets.filter((g) => g.url === '/coach/directory/').map((g) => g.params ?? {})
const lastQuery = () => directoryCalls().at(-1)!
async function moveMap(bounds: typeof camera.bounds, center: [number, number] = [19.8, 45.25]) {
  camera.bounds = bounds
  camera.center = center
  await act(async () => { camera.handlers.get('moveend')!() })
  // The page searches once the camera has been still for a moment (debounced).
  await act(async () => { await new Promise((r) => setTimeout(r, 260)) })
  await settle()
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.page = { coach, request: null, blocked: null }
  server.reviews = { average: 4.8, count: 1, reviews: [{ id: 'rev-1', rating: 5, text: 'Odlična tehnika.', author: 'Jelena', created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z', mine: false, verified: true, reply: 'Hvala!', replied_at: '2026-11-02T10:00:00Z' }], mine: null, can_review: false, review_available_from: null, review_after_days: 14 }
  server.emptyDirectory = false
  server.failDirectory = false
  server.sameVenue = false
  server.unavailableProfile = false
  server.posts = []
  server.puts = []
  server.deletes = []
  server.gets = []
  // The numbers below are Serbian ("4,8"); whatever app module loaded first may have set English.
  setFormatLocale('sr-Latn-RS')
  vi.mocked(currentPoint).mockReset()
  camera.handlers.clear()
  camera.markers = []
  camera.flights = []
  camera.fits = []
  camera.fail = false
  camera.container = null
  camera.bounds = { s: 45.2, w: 19.7, n: 45.3, e: 19.9 }
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('coach discovery entry', () => {
  it('always offers clear directory and map links above the coach preview', async () => {
    await mount('/trener')
    const links = [...host.querySelectorAll<HTMLAnchorElement>('a')]
    expect(links.map(a => a.getAttribute('href')).slice(0, 4)).toEqual(['/treneri', '/treneri?view=map', '/treneri?izbor=1', '/treneri/coach-1?src=list'])
    expect(links[0].textContent).toContain('coachSpace.directory.exploreCoaches')
    expect(links[1].textContent).toContain('coachSpace.directory.exploreMap')
  })

  it('keeps both discovery links available even when no coach is listed', async () => {
    server.emptyDirectory = true
    await mount('/trener')
    expect(host.querySelector('a[href="/treneri"]')).not.toBeNull()
    expect(host.querySelector('a[href="/treneri?view=map"]')).not.toBeNull()
    expect(host.textContent).toContain('coachSpace.directory.emptyTab')
  })
})

describe('the coach list: simple filters and orders', () => {
  it('shows each coach with stars and offers recommended, nearest and top rated', async () => {
    await mount('/treneri')
    expect(host.textContent).toContain('Ana Trener')
    expect(host.textContent).toContain('4,8')
    expect(host.textContent).toContain('(12)')
    expect(host.textContent).toContain('coachSpace.reviews.none')
    expect(lastQuery()).toMatchObject({ sort: 'recommended' })
    expect(lastQuery()).not.toHaveProperty('radius_km')
    await chooseOrder('rating')
    await settle()
    expect(lastQuery()).toMatchObject({ sort: 'rating' })
    expect(sortSelect().value).toBe('rating')
  })

  it('"Nearest" asks for the location once and then sorts by distance from the user', async () => {
    vi.mocked(currentPoint).mockResolvedValue({ lat: 45.25541, lon: 19.84528, accuracy: 12 })
    await mount('/treneri')
    await chooseOrder('distance')
    await settle()
    expect(currentPoint).toHaveBeenCalledOnce()
    expect(lastQuery()).toMatchObject({ sort: 'distance', lat: 45.255, lon: 19.845 })
    expect(host.textContent).toContain('coachSpace.discovery.kmFromYou(0,5)')
  })

  it('"Nearest" stays chosen while the location is pending, and "Recommended" cancels it', async () => {
    let resolve: (fix: { lat: number; lon: number; accuracy: number }) => void = () => {}
    vi.mocked(currentPoint).mockReturnValue(new Promise((r) => { resolve = r }))
    await mount('/treneri')
    await chooseOrder('distance')
    await settle()
    // The list waits in the recommended order, but the menu shows what was asked for.
    expect(sortSelect().value).toBe('distance')
    expect(lastQuery()).toMatchObject({ sort: 'recommended' })
    await chooseOrder('recommended')
    await settle()
    expect(sortSelect().value).toBe('recommended')
    // The location arriving later does not switch the list to Nearest.
    await act(async () => resolve({ lat: 45.25541, lon: 19.84528, accuracy: 12 }))
    await settle()
    expect(lastQuery()).toMatchObject({ sort: 'recommended' })
    expect(sortSelect().value).toBe('recommended')
  })

  it('after a denied location "Recommended" can still be chosen back', async () => {
    vi.mocked(currentPoint).mockRejectedValue(new Error('denied'))
    await mount('/treneri')
    await chooseOrder('distance')
    await settle()
    expect(sortSelect().value).toBe('distance')
    await chooseOrder('recommended')
    await settle()
    expect(sortSelect().value).toBe('recommended')
    expect(host.textContent).not.toContain('coachSpace.discovery.distanceNeedsLocation')
  })

  it('without a location "Nearest" says what it needs and keeps the list usable', async () => {
    vi.mocked(currentPoint).mockRejectedValue(new Error('denied'))
    await mount('/treneri')
    await chooseOrder('distance')
    await settle()
    expect(host.textContent).toContain('coachSpace.discovery.location_denied')
    expect(host.textContent).toContain('coachSpace.discovery.distanceNeedsLocation')
    expect(lastQuery()).toMatchObject({ sort: 'recommended' })
    expect(host.textContent).toContain('Ana Trener')
  })
})

describe('help me choose: the whole flow', () => {
  it('answers filter the list; changing a filter by hand ends the match', async () => {
    await mount('/treneri?izbor=1')
    const click = async (label: string) => {
      const b = [...host.querySelectorAll('button')].find((x) => x.textContent === label || x.textContent?.startsWith(label))
      if (!b) throw new Error(`no button ${label}`)
      await act(async () => { b.click() })
      await settle()
    }
    await click('coachSpace.specialty.weight_loss')
    await click('coachSpace.match.mode_online')
    await click('coachSpace.match.budgetMonthly(')
    const last = server.gets.filter((g) => g.url === '/coach/directory/').at(-1)!.params as Record<string, unknown>
    expect([last.mode, last.specialty, last.accepting, last.price_unit, last.service]).toEqual(['online', 'weight_loss', '1', 'monthly', 'online_coaching'])
    expect(host.textContent).toContain('coachSpace.match.resultTitle')
    const specialty = host.querySelector('select[aria-label="coachSpace.profile.specialties"]') as HTMLSelectElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(specialty, 'strength')
      specialty.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle()
    expect(host.textContent).not.toContain('coachSpace.match.resultTitle')
  })
})

describe('the coach map: the visible area is the search', () => {
  it('opens around the user and shows the coaches in the visible area, with no radius to pick', async () => {
    vi.mocked(currentPoint).mockResolvedValue({ lat: 45.25541, lon: 19.84528, accuracy: 12 })
    await mount('/treneri?view=map')
    expect(currentPoint).toHaveBeenCalledOnce()
    expect(camera.flights.at(-1)).toMatchObject({ center: [19.84528, 45.25541], zoom: 13 })
    await moveMap({ s: 45.21234, w: 19.71234, n: 45.29876, e: 19.98765 }, [19.84528, 45.25541])
    // Rounded outward to 3 decimals; distances from the user's own location.
    expect(lastQuery()).toMatchObject({ bbox: '45.212,19.712,45.299,19.988', lat: 45.255, lon: 19.845 })
    expect(lastQuery()).not.toHaveProperty('radius_km')
    expect(host.textContent).not.toContain('km</button>')
    expect(host.textContent).toContain('coachSpace.discovery.inArea(2)')
  })

  it('pinching out (a larger visible area) searches a larger area right away', async () => {
    vi.mocked(currentPoint).mockRejectedValue(new Error('denied'))
    await mount('/treneri?view=map')
    await moveMap({ s: 45.25, w: 19.84, n: 45.26, e: 19.85 })
    const small = lastQuery().bbox
    await moveMap({ s: 44.5, w: 19.0, n: 46.0, e: 21.0 })
    expect(lastQuery().bbox).toBe('44.5,19,46,21')
    expect(lastQuery().bbox).not.toBe(small)
    // Without GPS, distances are measured from the map center.
    expect(lastQuery()).toMatchObject({ lat: 45.25, lon: 19.8 })
    expect(host.textContent).toContain('coachSpace.discovery.location_denied')
  })

  it('tapping a coach shows the info card with stars and the profile link; tapping the map closes it', async () => {
    vi.mocked(currentPoint).mockRejectedValue(new Error('denied'))
    await mount('/treneri?view=map')
    await moveMap({ s: 45.2, w: 19.7, n: 45.3, e: 19.9 })
    // Two coaches about 10 m apart form one cluster; tapping it zooms in to separate them.
    const cluster = byLabel('coachSpace.discovery.clusterLabel(2)')!
    expect(cluster.textContent).toBe('2')
    await act(async () => { cluster.click() })
    expect(camera.fits.length + camera.flights.length).toBeGreaterThan(0)
    // Further in, each coach is its own marker.
    camera.markers = []
    const map = (await import('maplibre-gl')) as unknown as { Map: { prototype: { project: (p: [number, number]) => { x: number; y: number } } } }
    const project = map.Map.prototype.project
    map.Map.prototype.project = ([lng, lat]) => ({ x: (lng - 19.845) * 1000000, y: (45.255 - lat) * 1000000 })
    await moveMap({ s: 45.254, w: 19.844, n: 45.256, e: 19.846 })
    map.Map.prototype.project = project
    await act(async () => { byLabel('Ana Trener')!.click() })
    expect(host.querySelector('section[aria-label="Ana Trener"]')).not.toBeNull()
    expect(host.textContent).toContain('4,8')
    expect(host.querySelector('a[href="/treneri/coach-1?src=map"]')!.textContent).toContain('coachSpace.discovery.viewProfile')
    await act(async () => { camera.handlers.get('click')!() })
    expect(host.querySelector('section[aria-label="Ana Trener"]')).toBeNull()
  })

  it('lets a user select each coach at exactly the same venue', async () => {
    server.sameVenue = true
    vi.mocked(currentPoint).mockRejectedValue(new Error('denied'))
    await mount('/treneri?view=map')
    await moveMap({ s: 45.2, w: 19.7, n: 45.3, e: 19.9 })
    await act(async () => { byLabel('coachSpace.discovery.clusterChoose(2)')!.click() })
    const members = host.querySelector('section[aria-label="coachSpace.discovery.clusterMembers"]')!
    expect(members.textContent).toContain('Ana Trener')
    expect(members.textContent).toContain('Bojan Snaga')
    const choices = [...members.querySelectorAll('li button')] as HTMLButtonElement[]
    await act(async () => { choices.find(b => b.textContent?.includes('Bojan Snaga'))!.click() })
    expect(host.querySelector('section[aria-label="Bojan Snaga"]')).not.toBeNull()
    expect(host.querySelector('a[href="/treneri/coach-2?src=map"]')).not.toBeNull()
  })

  it('offers selection when nearby pins still overlap at maximum zoom', async () => {
    vi.mocked(currentPoint).mockRejectedValue(new Error('denied'))
    await mount('/treneri?view=map')
    await moveMap({ s: 45.2, w: 19.7, n: 45.3, e: 19.9 })
    await act(async () => { byLabel('coachSpace.discovery.clusterLabel(2)')!.click() })
    await moveMap({ s: 45.254, w: 19.844, n: 45.256, e: 19.846 })
    await act(async () => { byLabel('coachSpace.discovery.clusterChoose(2)')!.click() })
    expect(host.querySelector('section[aria-label="coachSpace.discovery.clusterMembers"]')).not.toBeNull()
  })

  it('shows an API failure on the map and retries the current visible area', async () => {
    server.failDirectory = true
    vi.mocked(currentPoint).mockRejectedValue(new Error('denied'))
    await mount('/treneri?view=map')
    await moveMap({ s: 45.2, w: 19.7, n: 45.3, e: 19.9 })
    await vi.waitFor(async () => { await settle(); expect(button('common.retry')).toBeDefined() })
    expect(host.textContent).toContain('Neuspelo.')
    expect(host.textContent).not.toContain('coachSpace.discovery.emptyArea')
    server.failDirectory = false
    await act(async () => { button('common.retry')!.click() })
    await vi.waitFor(async () => { await settle(); expect(host.textContent).toContain('coachSpace.discovery.inArea(2)') })
    expect(button('common.retry')).toBeUndefined()
    server.failDirectory = true
    await moveMap({ s: 44.5, w: 19.0, n: 46.0, e: 21.0 })
    await vi.waitFor(async () => { await settle(); expect(button('common.retry')).toBeDefined() })
    expect(host.textContent).not.toContain('coachSpace.discovery.inArea(2)')
  })

  it('without WebGL the list is shown with a short note', async () => {
    camera.fail = true
    vi.mocked(currentPoint).mockRejectedValue(new Error('unavailable'))
    await mount('/treneri?view=map')
    expect(host.textContent).toContain('coachSpace.discovery.mapUnavailable')
    expect(host.textContent).toContain('Ana Trener')
  })
})

describe('a coach profile from the directory', () => {
  it('sends a request with the message and only the chosen consents, then shows it waiting and can cancel it', async () => {
    await mount()
    expect(host.textContent).toContain('Ana Trener')
    expect(host.textContent).toContain('coachSpace.directory.addressLater')
    expect(host.querySelector('textarea')).toBeNull()
    await act(async () => { button('coachSpace.profileTabs.start')!.click() })
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
    const textarea = host.querySelector('textarea')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(textarea, 'Želim da ojačam leđa.')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const measurements = host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[0]
    await act(async () => { measurements.click() })
    await act(async () => { button('coachSpace.directory.send')!.click() })
    await settle()
    expect(server.posts[0]).toEqual({
      url: '/coach/requests/',
      body: { coach_id: 'coach-1', message: 'Želim da ojačam leđa.', share_measurements: true, share_nutrition: false, share_readiness: false, coach_sets_nutrition: false },
    })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(host.textContent).toContain('coachSpace.directory.sentTitle')
    await act(async () => { button('coachSpace.directory.cancel')!.click() })
    await settle()
    expect(server.posts[1].url).toBe('/coach/requests/r1/cancel/')
  })

  it('with a coach already, explains why there is no request form', async () => {
    server.page = { coach, request: null, blocked: 'has_coach' }
    await mount()
    expect(host.textContent).toContain('coachSpace.directory.blocked_has_coach')
    expect(host.querySelector('textarea')).toBeNull()
    expect(button('coachSpace.directory.send')).toBeUndefined()
    expect(button('coachSpace.profileTabs.start')).toBeUndefined()
  })

  it('updates the fixed price when another service is selected and includes the selection in the request', async () => {
    const service = { category: 'individual', description: '', currency: 'RSD', billing_period: 'per_session', duration_minutes: 60, sessions_count: null, free_consultation: false, price_type: 'fixed' }
    server.page = { ...server.page, services: [
      { ...service, id: 's1', name: 'Individual session', price: '2000.00' },
      { ...service, id: 's2', category: 'group', name: 'Small group', price: '1100.00', price_type: 'from' },
    ] }
    await mount()
    await act(async () => { button('coachSpace.profileTabs.prices')!.click() })
    const choices = () => Array.from(host.querySelectorAll<HTMLButtonElement>('button[aria-pressed]')).filter(b => b.textContent?.includes('coachSpace.profileTabs.selectService') || b.textContent?.includes('coachSpace.profileTabs.selectedService'))
    await act(async () => { choices()[0].click() })
    expect(host.querySelector('[data-testid="profile-price-summary"]')?.textContent).toContain('Individual session')
    await act(async () => { choices()[1].click() })
    expect(choices()[1].getAttribute('aria-pressed')).toBe('true')
    expect(choices()[0].getAttribute('aria-pressed')).toBe('false')
    expect(host.querySelector('[data-testid="profile-price-summary"]')?.textContent).toContain('Small group')
    expect(host.querySelector('[data-testid="profile-price-summary"]')?.textContent).toContain('coachSpace.pricing.from')
    await act(async () => { button('coachSpace.profileTabs.start')!.click() })
    expect(host.querySelector('[role="dialog"]')?.textContent).toContain('Small group')
    await act(async () => { button('coachSpace.directory.send')!.click() })
    await settle()
    expect(server.posts[0].body).toMatchObject({ message: 'coachSpace.profileTabs.interestedIn(Small group)' })
  })

  it('switches profile sections while keeping the request action available', async () => {
    await mount()
    expect(button('coachSpace.profileTabs.overview')?.getAttribute('aria-pressed')).toBe('true')
    await act(async () => { button('coachSpace.profileTabs.prices')!.click() })
    expect(button('coachSpace.profileTabs.prices')?.getAttribute('aria-pressed')).toBe('true')
    expect(host.textContent).toContain('coachSpace.profileTabs.noPrices')
    expect(button('coachSpace.profileTabs.start')).toBeDefined()
    await act(async () => { button('coachSpace.profileTabs.reviews')!.click() })
    expect(button('coachSpace.profileTabs.reviews')?.getAttribute('aria-pressed')).toBe('true')
    expect(host.querySelector('textarea')).toBeNull()
    expect(button('coachSpace.profileTabs.start')).toBeDefined()
  })
})

describe('reviews on the public profile', () => {
  it('shows the average, the count and confirmed-collaboration reviews with the coach reply', async () => {
    await mount()
    expect(host.textContent).toContain('coachSpace.reviews.title')
    expect(host.textContent).toContain('4,8')
    expect(host.textContent).toContain('coachSpace.reviews.count(1)')
    expect(host.textContent).toContain('coachSpace.reviews.verifiedNote(14)')
    expect(host.textContent).toContain('Jelena')
    expect(host.textContent).toContain('coachSpace.reviews.verified')
    expect(host.textContent).toContain('Odlična tehnika.')
    expect(host.textContent).toContain('Hvala!')
    // Not eligible: no form.
    expect(button('coachSpace.reviews.save')).toBeUndefined()
  })

  it('shows an anonymous author without relying on an account name', async () => {
    server.reviews = { ...server.reviews, reviews: [{ ...(server.reviews.reviews as Record<string, unknown>[])[0], author: '' }] }
    await mount()
    expect(host.textContent).toContain('coachSpace.reviews.anonymous')
  })

  it('lets the author delete their own review from an unavailable coach profile', async () => {
    server.unavailableProfile = true
    server.reviews = { ...server.reviews, reviews: [], average: null, count: 0, can_review: false, mine: { id: 'mine', rating: 4, text: 'My review', author: 'Marko', hidden: false } }
    await mount()
    expect(host.textContent).toContain('My review')
    expect(button('coachSpace.reviews.edit')).toBeUndefined()
    vi.stubGlobal('confirm', vi.fn(() => true))
    await act(async () => { button('coachSpace.reviews.delete')!.click() })
    await settle()
    expect(server.deletes).toEqual(['/coach/directory/coach-1/review/'])
    expect(host.textContent).not.toContain('My review')
  })

  it('before 14 days says from when the client can rate', async () => {
    server.reviews = { ...server.reviews, review_available_from: '2026-12-23T10:00:00Z' }
    await mount()
    expect(host.textContent).toContain('coachSpace.reviews.availableFrom(')
    expect(button('coachSpace.reviews.save')).toBeUndefined()
  })

  it('an eligible client rates with stars and a comment, then can edit or delete it', async () => {
    server.page = { coach, request: null, blocked: 'connected' }
    server.reviews = { ...server.reviews, can_review: true }
    await mount()
    await act(async () => { button('coachSpace.profileTabs.reviews')!.click() })
    expect(button('coachSpace.reviews.save')!.disabled).toBe(true)
    await act(async () => { byLabel('coachSpace.reviews.starsLabel(4)')!.click() })
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="coachSpace.reviews.comment"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, '  Odlično vodi trening.  ')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { button('coachSpace.reviews.save')!.click() })
    await settle()
    expect(server.puts).toEqual([{ url: '/coach/directory/coach-1/review/', body: { rating: 4, text: 'Odlično vodi trening.' } }])
    expect(host.textContent).toContain('coachSpace.reviews.yourReview')
    vi.stubGlobal('confirm', vi.fn(() => true))
    await act(async () => { button('coachSpace.reviews.delete')!.click() })
    await settle()
    expect(server.deletes).toEqual(['/coach/directory/coach-1/review/'])
    expect(button('coachSpace.reviews.save')).toBeDefined()
  })
})

describe('public venue camera synchronization', () => {
  it('blocks confirmation while the vector camera moves and saves the settled center', async () => {
    const save = vi.fn()
    root = createRoot(host)
    await act(async () => { root.render(<MemoryRouter><PublicVenuePicker value={null} onChange={save} /></MemoryRouter>) })
    await act(async () => { button('coachSpace.directory.chooseVenue')!.click() })
    await vi.waitFor(async () => { await settle(); expect(camera.handlers.has('moveend')).toBe(true) })
    await act(async () => {
      camera.handlers.get('movestart')!()
      camera.center = [19.8454, 45.2554]
    })
    expect(button('coachSpace.directory.confirmVenue')?.disabled).toBe(true)
    await act(async () => { camera.handlers.get('moveend')!() })
    expect(button('coachSpace.directory.confirmVenue')?.disabled).toBe(false)
    await act(async () => { button('coachSpace.directory.confirmVenue')!.click() })
    expect(save).toHaveBeenCalledWith({ lat: 45.255, lon: 19.845 })
  })
})
