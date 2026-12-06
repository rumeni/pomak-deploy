import { describe, expect, it, vi } from 'vitest'
import { project, unproject, publicPoint, transformView, currentPoint, radiusZoom, nearbyZoom, mapScale, measuredRadiusZoom } from './geo'

describe('coach location', () => {
  it('accepts zero, rounds public coordinates and rejects invalid or partial locations', () => {
    expect(publicPoint(0, 0)).toEqual({ lat: 0, lon: 0 })
    expect(publicPoint(44.81234, 20.45678)).toEqual({ lat: 44.812, lon: 20.457 })
    expect(publicPoint(86, 20)).toBeNull()
    expect(publicPoint(44, undefined)).toBeNull()
    expect(publicPoint(NaN, 20)).toBeNull()
    expect(publicPoint(44, 181)).toBeNull()
  })
  it('round trips map coordinates at multiple zoom levels and wraps longitude', () => {
    const point = { lat: 44.812, lon: 20.457 }
    for (const zoom of [3, 7, 12, 17]) {
      const pixel = project(point, zoom)
      const back = unproject(pixel.x, pixel.y, zoom)
      expect(back.lat).toBeCloseTo(point.lat, 8)
      expect(back.lon).toBeCloseTo(point.lon, 8)
      expect(unproject(pixel.x + 256 * 2 ** zoom, pixel.y, zoom).lon).toBeCloseTo(point.lon, 8)
    }
  })
})

describe('map gestures', () => {
  it('keeps the point under a pinch fixed and clamps zoom', () => {
    const center = { lat: 44.812, lon: 20.457 }
    const from = { x: 35, y: -20 }
    const to = { x: 70, y: 15 }
    const old = project(center, 10)
    const next = transformView(center, 10, 11.5, from, to)
    const anchor = unproject(old.x + from.x, old.y + from.y, 10)
    const atZoom = project(anchor, next.zoom)
    const newCenter = project(next.center, next.zoom)
    expect(atZoom.x - newCenter.x).toBeCloseTo(to.x, 6)
    expect(atZoom.y - newCenter.y).toBeCloseTo(to.y, 6)
    expect(transformView(center, 10, 30, from, to).zoom).toBe(18)
    expect(transformView(center, 10, 0, from, to).zoom).toBe(3)
  })
})

describe('fresh precise device location', () => {
  function device() {
    let update: PositionCallback = () => {}
    let error: PositionErrorCallback = () => {}
    const watchPosition = vi.fn((success: PositionCallback, failure: PositionErrorCallback) => {
      update = success; error = failure; return 7
    })
    const clearWatch = vi.fn()
    const geolocation = { watchPosition, clearWatch } as unknown as Geolocation
    const emit = (lat: number, lon: number, accuracy: number, timestamp = Date.now()) => update({
      coords: { latitude: lat, longitude: lon, accuracy }, timestamp,
    } as GeolocationPosition)
    return { geolocation, watchPosition, clearWatch, emit, deny: () => error({ code: 1 } as GeolocationPositionError) }
  }

  it('requests fresh high accuracy, ignores stale and coarse estimates, preserves exact coordinates', async () => {
    const d = device()
    const promise = currentPoint(d.geolocation)
    expect(d.watchPosition).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 })
    d.emit(44.1, 20.8, 50000)
    d.emit(44.1, 20.8, 15, Date.now() - 60000)
    expect(d.clearWatch).not.toHaveBeenCalled()
    d.emit(44.812345, 20.456789, 18)
    await expect(promise).resolves.toEqual({ lat: 44.812345, lon: 20.456789, accuracy: 18 })
    expect(d.clearWatch).toHaveBeenCalledWith(7)
  })

  it('stabilizes the first precise GPS reading and prefers a newer reading', async () => {
    vi.useFakeTimers()
    try {
      const d = device()
      const promise = currentPoint(d.geolocation, true)
      d.emit(44.1, 20.8, 11)
      await vi.advanceTimersByTimeAsync(1000)
      expect(d.clearWatch).not.toHaveBeenCalled()
      d.emit(44.812345, 20.456789, 12)
      await vi.advanceTimersByTimeAsync(1000)
      await expect(promise).resolves.toEqual({ lat: 44.812345, lon: 20.456789, accuracy: 12 })
      expect(d.clearWatch).toHaveBeenCalledWith(7)
    } finally { vi.useRealTimers() }
  })

  it('rejects an inaccurate city-level fix at the deadline', async () => {
    vi.useFakeTimers()
    try {
      const d = device()
      const promise = currentPoint(d.geolocation)
      const assertion = expect(promise).rejects.toThrow('imprecise')
      d.emit(44.1, 20.8, 20000)
      await vi.advanceTimersByTimeAsync(15000)
      await assertion
      expect(d.clearWatch).toHaveBeenCalledWith(7)
    } finally { vi.useRealTimers() }
  })

  it('uses a bounded best acceptable fix at timeout and rejects denied permission', async () => {
    vi.useFakeTimers()
    try {
      const d = device()
      const promise = currentPoint(d.geolocation)
      d.emit(44.8, 20.4, 220)
      d.emit(44.81, 20.41, 150)
      d.emit(44.1, 20.8, 5000)
      await vi.advanceTimersByTimeAsync(15000)
      await expect(promise).resolves.toEqual({ lat: 44.81, lon: 20.41, accuracy: 150 })
      const second = device()
      const denied = currentPoint(second.geolocation)
      const assertion = expect(denied).rejects.toThrow('denied')
      second.deny()
      await assertion
      expect(second.clearWatch).toHaveBeenCalledWith(7)
    } finally { vi.useRealTimers() }
  })

  it('fits a 10 km radius in a mobile viewport and zooms in for smaller radii', () => {
    const point = { lat: 44.81, lon: 20.45 }
    const z = radiusZoom(point, 10)
    const diameter = 20 * 256 * 2 ** z / (40075.017 * Math.cos(point.lat * Math.PI / 180))
    expect(diameter).toBeCloseTo(256, 5)
    expect(radiusZoom(point, 1)).toBeGreaterThan(z)
  })
})

it('keeps GPS at neighborhood scale independently of a wide search radius', () => {
  const point = { lat: 44.81, lon: 20.45 }
  expect(nearbyZoom(point, 5)).toBeGreaterThan(radiusZoom(point, 5))
  expect(nearbyZoom(point, 50)).toBe(14)
  expect(nearbyZoom(point, 1)).toBeGreaterThanOrEqual(14)
  const scale = mapScale(point, 14)
  expect(scale.meters).toBeGreaterThan(0)
  expect(scale.pixels).toBeLessThanOrEqual(92)
})

it('fits each radius using real map width and height rather than the default phone width', () => {
  const point = { lat: 44.81, lon: 20.45 }
  for (const viewport of [{ width: 350, height: 500 }, { width: 560, height: 420 }]) {
    const usable = Math.min(viewport.width - 64, viewport.height - 144)
    for (const radiusKm of [1, 5, 10, 25, 50]) {
      const z = measuredRadiusZoom({ point, radiusKm }, viewport)
      const diameter = 2 * radiusKm * 256 * 2 ** z / (40075.017 * Math.cos(point.lat * Math.PI / 180))
      expect(diameter).toBeCloseTo(usable, 5)
    }
  }
  expect(measuredRadiusZoom({ point, radiusKm: 5 }, { width: 0, height: 0 })).toBe(radiusZoom(point, 5))
})
