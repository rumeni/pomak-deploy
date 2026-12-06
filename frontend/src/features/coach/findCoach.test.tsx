// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A tiny fake server for one listed coach.
const server = vi.hoisted(() => ({
  page: null as unknown as Record<string, unknown>,
  emptyDirectory: false,
  posts: [] as { url: string; body: unknown }[],
  gets: [] as { url: string; params: unknown }[],
}))

const coach = vi.hoisted(() => ({
  id: 'coach-1', name: 'Ana Trener', years_experience: 6, specialties: ['strength'], qualifications: '',
  bio: 'Snaga i tehnika.', work_mode: 'in_person', gym_name: 'Teretana Pomak', city: 'Novi Sad', photo: null,
  accepting_clients: true,
}))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string, options?: { params?: Record<string, unknown> }) => {
      server.gets.push({ url, params: options?.params })
      if (url === '/coach/directory/') {
        return { data: { cities: ['Novi Sad'], specialties: ['strength'], coaches: server.emptyDirectory ? [] : [{
          ...coach, location: { lat: 45.255, lon: 19.845 },
          ...(options?.params?.lat !== undefined ? { distance_km: 0.5 } : {}),
        }] } }
      }
      if (url === '/coach/directory/coach-1/') return { data: server.page }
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
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('./pictures', () => ({ usePictureUrl: () => ({ url: null, failed: false }), coachPhotoPath: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'sr' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))

vi.mock('./geo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./geo')>()
  return { ...actual, currentPoint: vi.fn() }
})

// Model camera events explicitly instead of relying on WebGL or network tiles in happy-dom.
const camera = vi.hoisted(() => ({
  center: [0, 0] as [number, number],
  zoom: 6,
  handlers: new Map<string, () => void>(),
  disableKeyboardRotation: vi.fn(),
  fail: false,
  container: null as HTMLElement | null,
}))
vi.mock('maplibre-gl', () => ({
  Map: class {
    touchZoomRotate = { disableRotation: vi.fn() }
    keyboard = { disableRotation: camera.disableKeyboardRotation }
    constructor(options: { center: [number, number]; zoom: number; container: HTMLElement }) {
      if (camera.fail) throw new Error('WebGL unavailable')
      camera.container = options.container
      camera.center = options.center
      camera.zoom = options.zoom
      camera.handlers.clear()
    }
    on(event: string, fn: () => void) {
      camera.handlers.set(event, fn)
      if (event === 'load') queueMicrotask(fn)
      return this
    }
    getCenter() { return { lng: camera.center[0], lat: camera.center[1] } }
    getZoom() { return camera.zoom }
    resize() {}
    remove() { camera.handlers.clear() }
    setStyle() {}
    isStyleLoaded() { return true }
    getStyle() { return { layers: [] } }
    setLayoutProperty() {}
    jumpTo(options: { center: [number, number] }) { camera.center = options.center }
    isMoving() { return false }
    easeTo(options: { zoom: number; center?: [number, number] }) {
      camera.handlers.get('movestart')?.()
      if (options.center) camera.center = options.center
      camera.zoom = options.zoom
      camera.handlers.get('moveend')?.()
    }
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

async function mount(directory = false, entry?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  root = createRoot(host)
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[entry ?? (directory ? '/treneri' : '/treneri/coach-1')]}>
          <Routes><Route path="/trener" element={<CoachPreviewList />} /><Route path="/treneri" element={<FindCoachPage />} /><Route path="/treneri/:id" element={<CoachPublicPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await settle()
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.page = { coach, request: null, blocked: null }
  server.emptyDirectory = false
  server.posts = []
  server.gets = []
  vi.mocked(currentPoint).mockReset()
  camera.handlers.clear()
  camera.disableKeyboardRotation.mockClear()
  camera.fail = false
  camera.container = null
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('coach discovery entry', () => {
  it('always offers clear directory and map links above the coach preview', async () => {
    await mount(false, '/trener')
    const links = [...host.querySelectorAll<HTMLAnchorElement>('a')]
    expect(links.map(a => a.getAttribute('href'))).toEqual(['/treneri', '/treneri?view=map', '/treneri/coach-1'])
    expect(links[0].textContent).toContain('coachSpace.directory.exploreCoaches')
    expect(links[1].textContent).toContain('coachSpace.directory.exploreMap')
    expect(host.textContent).not.toContain('coachSpace.directory.seeAll')
  })

  it('keeps both discovery links available even when no coach is listed', async () => {
    server.emptyDirectory = true
    await mount(false, '/trener')
    expect(host.querySelector('a[href="/treneri"]')).not.toBeNull()
    expect(host.querySelector('a[href="/treneri?view=map"]')).not.toBeNull()
    expect(host.textContent).toContain('coachSpace.directory.emptyTab')
  })

  it('opens the map directly from the coach tab without requesting location permission', async () => {
    await mount(false, '/trener')
    await act(async () => { host.querySelector<HTMLAnchorElement>('a[href="/treneri?view=map"]')!.click() })
    await vi.waitFor(async () => { await settle(); expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false) })
    expect(button('coachSpace.directory.list')).toBeDefined()
    expect(currentPoint).not.toHaveBeenCalled()
  })
})

describe('a coach profile from the directory', () => {
  it('sends a request with the message and only the chosen consents, then shows it waiting and can cancel it', async () => {
    await mount()
    expect(host.textContent).toContain('Ana Trener')
    // The public card never shows a street address.
    expect(host.textContent).toContain('coachSpace.directory.addressLater')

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
    expect(host.textContent).toContain('coachSpace.directory.sentTitle')
    expect(host.querySelector('textarea')).toBeNull()

    await act(async () => { button('coachSpace.directory.cancel')!.click() })
    await settle()
    expect(server.posts[1].url).toBe('/coach/requests/r1/cancel/')
    expect(host.querySelector('textarea')).not.toBeNull()
  })

  it('with a coach already, explains why there is no request form', async () => {
    server.page = { coach, request: null, blocked: 'has_coach' }
    await mount()
    expect(host.textContent).toContain('coachSpace.directory.blocked_has_coach')
    expect(host.querySelector('textarea')).toBeNull()
    expect(button('coachSpace.directory.send')).toBeUndefined()
  })
})

describe('coach directory location search', () => {
  it('shows a map pin, searches its center and clears the radius filter', async () => {
    await mount(true)
    await act(async () => { button('coachSpace.directory.map')!.click() })
    await vi.waitFor(async () => { await settle(); expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false) })
    expect(camera.disableKeyboardRotation).toHaveBeenCalledOnce()
    expect(camera.container?.style.width).toBe('100%')
    expect(camera.container?.style.height).toBe('100%')
    expect(camera.container?.parentElement?.classList.contains('absolute')).toBe(true)
    expect(camera.container?.classList.contains('absolute')).toBe(false)
    const marker = host.querySelector<HTMLButtonElement>('button[aria-label="Ana Trener"]')!
    expect(marker).not.toBeNull()
    await act(async () => { marker.click() })
    expect(host.querySelector('a[aria-label="Ana Trener"]')?.getAttribute('href')).toBe('/treneri/coach-1')
    const preview = host.querySelector('section[aria-label="coachSpace.directory.selectedCoaches"]')!
    expect(preview.closest('[role="region"]')).not.toBeNull()
    expect(preview.textContent).toContain('coachSpace.card.years')
    expect(preview.textContent).toContain('coachSpace.specialty.strength')
    expect(preview.textContent).toContain('coachSpace.directory.acceptingNew')
    await act(async () => { preview.querySelector<HTMLButtonElement>('button')!.click() })
    expect(host.querySelector('section[aria-label="coachSpace.directory.selectedCoaches"]')).toBeNull()
    expect(host.querySelector('button[aria-label="coachSpace.directory.pan_west"]')).toBeNull()
    await act(async () => { button('coachSpace.directory.searchHere')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).toEqual({ lat: 45.255, lon: 19.845, radius_km: 5 })
    expect(host.textContent).toContain('coachSpace.directory.distance')
    await act(async () => { button('coachSpace.directory.clearNearby')!.click() })
    await settle()
    expect(button('coachSpace.directory.clearNearby')).toBeUndefined()
  })

  it('requests GPS only on demand and searches even at zero coordinates', async () => {
    vi.mocked(currentPoint).mockResolvedValue({ lat: 0, lon: 0, accuracy: 12 })
    await mount(true)
    expect(currentPoint).not.toHaveBeenCalled()
    await act(async () => { button('coachSpace.directory.nearMe')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).toEqual({ lat: 0, lon: 0, radius_km: 5 })
  })

  it('centers the live vector camera on the exact GPS fix but queries only rounded coordinates', async () => {
    vi.mocked(currentPoint).mockResolvedValue({ lat: 44.812345, lon: 20.456789, accuracy: 18 })
    await mount(true)
    await act(async () => { button('coachSpace.directory.map')!.click() })
    await vi.waitFor(async () => { await settle(); expect(camera.handlers.has('load')).toBe(true) })
    const originalContainer = camera.container
    await act(async () => { button('coachSpace.directory.nearMe')!.click() })
    await vi.waitFor(async () => {
      await settle()
      expect(camera.container).toBe(originalContainer)
      expect(camera.center).toEqual([20.456789, 44.812345])
      expect(camera.zoom).toBeGreaterThanOrEqual(13)
      expect(server.gets.at(-1)?.params).toEqual({ lat: 44.812, lon: 20.457, radius_km: 5 })
      expect(host.textContent).toContain('coachSpace.directory.gpsAccuracy')
    })
    expect(host.querySelector('[aria-label="coachSpace.directory.gpsLocation"]')).not.toBeNull()
  })

  it('keeps advanced filters hidden and fits every radius around the committed GPS anchor', async () => {
    vi.mocked(currentPoint).mockResolvedValue({ lat: 44.812345, lon: 20.456789, accuracy: 18 })
    await mount(true)
    expect(host.querySelector('select')).toBeNull()
    await act(async () => { button('coachSpace.directory.filtersShort')!.click() })
    expect(host.querySelectorAll('select')).toHaveLength(3)
    await act(async () => { button('coachSpace.directory.showResults')!.click() })
    expect(host.querySelector('select')).toBeNull()
    await act(async () => { button('coachSpace.directory.nearMe')!.click() })
    await vi.waitFor(async () => { await settle(); expect(camera.zoom).toBeGreaterThanOrEqual(13) })
    const before = camera.zoom
    await act(async () => { button('1 km')!.click() })
    await settle()
    expect(button('1 km')?.getAttribute('aria-pressed')).toBe('true')
    expect(server.gets.at(-1)?.params).toEqual({ lat: 44.812, lon: 20.457, radius_km: 1 })
    expect(camera.zoom).toBeLessThan(before)
    const small = camera.zoom
    expect(camera.center).toEqual([20.456789, 44.812345])
    expect(host.querySelector('[data-search-radius="1"]')).not.toBeNull()
    await act(async () => { button('25 km')!.click() })
    await settle()
    expect(camera.zoom).toBeLessThan(small)
    expect(camera.center).toEqual([20.456789, 44.812345])
    expect(server.gets.at(-1)?.params).toEqual({ lat: 44.812, lon: 20.457, radius_km: 25 })
    expect(host.querySelector('[data-search-radius="25"]')).not.toBeNull()
    await act(async () => { button('coachSpace.directory.fitArea')!.click() })
    await settle()
    expect(camera.center).toEqual([20.456789, 44.812345])
  })

  it('uses the live map center for explicit area search and retains the GPS marker separately', async () => {
    vi.mocked(currentPoint).mockResolvedValue({ lat: 44.812345, lon: 20.456789, accuracy: 18 })
    await mount(true)
    await act(async () => { button('coachSpace.directory.nearMe')!.click() })
    await vi.waitFor(async () => { await settle(); expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false) })
    await act(async () => { camera.center = [20.5, 44.85] })
    await act(async () => { button('coachSpace.directory.searchHere')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).toEqual({ lat: 44.85, lon: 20.5, radius_km: 5 })
    expect(host.textContent).toContain('coachSpace.directory.selectedArea')
    expect(host.querySelector('[aria-label="coachSpace.directory.searchCenter"]')).not.toBeNull()
    await act(async () => { button('10 km')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).toEqual({ lat: 44.85, lon: 20.5, radius_km: 10 })
    expect(camera.center).toEqual([20.5, 44.85])
    await act(async () => { button('coachSpace.directory.nearMe')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).toEqual({ lat: 44.812, lon: 20.457, radius_km: 10 })
    expect(host.textContent).toContain('coachSpace.directory.aroundYou')
    expect(host.querySelector('[aria-label="coachSpace.directory.searchCenter"]')).toBeNull()
  })

  it('selecting a radius on an unfiltered map searches immediately', async () => {
    await mount(true)
    await act(async () => { button('coachSpace.directory.map')!.click() })
    await vi.waitFor(async () => { await settle(); expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false) })
    await act(async () => { button('10 km')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).toEqual({ lat: 45.255, lon: 19.845, radius_km: 10 })
    expect(host.querySelector('[data-search-radius="10"]')).not.toBeNull()
  })

  it('waits for an unfiltered camera pan to settle before creating the first radius anchor', async () => {
    await mount(true)
    await act(async () => { button('coachSpace.directory.map')!.click() })
    await vi.waitFor(async () => { await settle(); expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false) })
    const requests = server.gets.length
    await act(async () => {
      camera.handlers.get('movestart')!()
      camera.center = [20.42, 44.81]
    })
    expect(button('10 km')?.disabled).toBe(true)
    await act(async () => { button('10 km')!.click() })
    await settle()
    expect(server.gets.length).toBe(requests)
    await act(async () => {
      camera.center = [20.45, 44.82]
      camera.handlers.get('moveend')!()
    })
    expect(button('10 km')?.disabled).toBe(false)
    await act(async () => { button('10 km')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).toEqual({ lat: 44.82, lon: 20.45, radius_km: 10 })
  })

  it('retains the explored center and zoom on fallback after a consumed fit', async () => {
    await mount(true)
    await act(async () => { button('coachSpace.directory.map')!.click() })
    await vi.waitFor(async () => { await settle(); expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false) })
    await act(async () => { button('5 km')!.click() })
    await settle()
    await act(async () => {
      camera.handlers.get('movestart')!()
      camera.center = [20.45, 44.82]
      camera.zoom = 13
      camera.handlers.get('moveend')!()
    })
    await act(async () => { camera.handlers.get('webglcontextlost')!() })
    await settle()
    expect(host.querySelector('a[href="https://www.openstreetmap.org/copyright"]')).not.toBeNull()
    expect(host.textContent).toContain('500 m')
    await act(async () => { button('coachSpace.directory.searchHere')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).toEqual({ lat: 44.82, lon: 20.45, radius_km: 5 })
  })

  it('rejects coarse location without sending a nearby search', async () => {
    vi.mocked(currentPoint).mockRejectedValue(new Error('imprecise'))
    await mount(true)
    await act(async () => { button('coachSpace.directory.nearMe')!.click() })
    await settle()
    expect(host.textContent).toContain('coachSpace.directory.locationImprecise')
    expect(server.gets.at(-1)?.params).toEqual({})
  })

  it('keeps manual map search available if GPS is denied', async () => {
    vi.mocked(currentPoint).mockRejectedValue(new Error('denied'))
    await mount(true)
    await act(async () => { button('coachSpace.directory.nearMe')!.click() })
    await settle()
    expect(host.textContent).toContain('coachSpace.directory.locationError')
    await act(async () => { button('coachSpace.directory.map')!.click() })
    expect(button('coachSpace.directory.searchHere')).toBeDefined()
  })

  it('falls back to raster on WebGL context loss after loading', async () => {
    await mount(true)
    await act(async () => { button('coachSpace.directory.map')!.click() })
    await vi.waitFor(async () => { await settle(); expect(camera.handlers.has('webglcontextlost')).toBe(true) })
    await act(async () => { camera.handlers.get('webglcontextlost')!() })
    expect(host.querySelector('a[href="https://www.openstreetmap.org/copyright"]')).not.toBeNull()
    expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false)
  })

  it('allows raster dragging, pinching and double-click zoom inside the directory section', async () => {
    camera.fail = true
    await mount(true)
    await act(async () => { button('coachSpace.directory.map')!.click() })
    await vi.waitFor(async () => { await settle(); expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false) })
    const region = host.querySelector<HTMLDivElement>('[role="region"][aria-label="coachSpace.directory.map"]')!
    expect(region.closest('section')).not.toBeNull()
    const pointer = (type: string, pointerId: number, clientX: number, clientY: number) =>
      region.dispatchEvent(new PointerEvent(type, { bubbles: true, button: 0, pointerId, clientX, clientY }))
    await act(async () => { pointer('pointerdown', 1, 100, 100) })
    expect(button('coachSpace.directory.searchHere')?.disabled).toBe(true)
    await act(async () => { pointer('pointermove', 1, 180, 100); pointer('pointerup', 1, 180, 100) })
    expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false)
    const tile = region.querySelector<HTMLImageElement>('img')!
    const initialZoom = Number(tile.src.match(/\/(\d+)\/\d+\/\d+\.png$/)?.[1])
    expect(Number.isFinite(initialZoom)).toBe(true)
    await act(async () => {
      pointer('pointerdown', 1, 100, 100)
      pointer('pointerdown', 2, 150, 100)
      pointer('pointermove', 2, 200, 100)
      pointer('pointerup', 1, 100, 100)
      pointer('pointerup', 2, 200, 100)
    })
    const zoomAfterPinch = Number(region.querySelector<HTMLImageElement>('img')!.src.match(/\/(\d+)\/\d+\/\d+\.png$/)?.[1])
    expect(zoomAfterPinch).toBe(initialZoom + 1)
    await act(async () => { region.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })) })
    const zoomAfterDoubleClick = Number(region.querySelector<HTMLImageElement>('img')!.src.match(/\/(\d+)\/\d+\/\d+\.png$/)?.[1])
    expect(zoomAfterDoubleClick).toBe(zoomAfterPinch + 1)
    await act(async () => { button('coachSpace.directory.searchHere')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).not.toEqual({ lat: 45.255, lon: 19.845, radius_km: 5 })
  })

  it('falls back to raster and retains manual search when WebGL is unavailable', async () => {
    camera.fail = true
    await mount(true)
    await act(async () => { button('coachSpace.directory.map')!.click() })
    await vi.waitFor(async () => { await settle(); expect(button('coachSpace.directory.searchHere')?.disabled).toBe(false) })
    await act(async () => { button('coachSpace.directory.searchHere')!.click() })
    await settle()
    expect(server.gets.at(-1)?.params).toEqual({ lat: 45.255, lon: 19.845, radius_km: 5 })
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
    await act(async () => { button('coachSpace.directory.confirmVenue')!.click() })
    expect(save).not.toHaveBeenCalled()
    await act(async () => { camera.handlers.get('moveend')!() })
    expect(button('coachSpace.directory.confirmVenue')?.disabled).toBe(false)
    await act(async () => { button('coachSpace.directory.confirmVenue')!.click() })
    expect(save).toHaveBeenCalledWith({ lat: 45.255, lon: 19.845 })
  })
})
