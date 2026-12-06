export type Point = { lat: number; lon: number }
export type LocationFix = Point & { accuracy: number }
export type RadiusFit = { point: Point; radiusKm: number; zoom?: number }
export const SERBIA: Point = { lat: 44.1, lon: 20.8 }
export const RADII = [1, 5, 10, 25, 50] as const
export const DEFAULT_RADIUS_KM = 5
export const MAX_LAT = 85

export function publicPoint(lat: number | null | undefined, lon: number | null | undefined): Point | null {
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)
    || Math.abs(lat) > MAX_LAT || Math.abs(lon) > 180) return null
  return { lat: Math.round(lat * 1000) / 1000, lon: Math.round(lon * 1000) / 1000 }
}

export function project(point: Point, zoom: number) {
  const size = 256 * 2 ** zoom
  const sin = Math.sin(Math.max(-MAX_LAT, Math.min(MAX_LAT, point.lat)) * Math.PI / 180)
  return { x: (point.lon + 180) / 360 * size, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size }
}

export function unproject(x: number, y: number, zoom: number): Point {
  const size = 256 * 2 ** zoom
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI
  return { lat: Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)), lon: ((x / size * 360 % 360) + 360) % 360 - 180 }
}

/** Obtain a fresh device fix rather than accepting a city-level network estimate. */
export function currentPoint(geolocation: Geolocation | undefined = globalThis.navigator?.geolocation, stabilize = false): Promise<LocationFix> {
  return new Promise((resolve, reject) => {
    if (!geolocation) { reject(new Error('unavailable')); return }
    let id: number | undefined
    let finished = false
    let best: LocationFix | undefined
    let latestPrecise: LocationFix | undefined
    let stabilizationTimer: ReturnType<typeof setTimeout> | undefined
    const finish = (fix?: LocationFix, reason = 'imprecise') => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      clearTimeout(stabilizationTimer)
      if (id !== undefined) geolocation.clearWatch(id)
      if (fix) resolve(fix)
      else reject(new Error(reason))
    }
    const timer = setTimeout(() => finish(latestPrecise ?? (best && best.accuracy <= 250 ? best : undefined)), 15000)
    try {
      id = geolocation.watchPosition(({ coords, timestamp }) => {
        if (finished || Date.now() - timestamp > 30000) return
        const { latitude: lat, longitude: lon, accuracy } = coords
        if (!publicPoint(lat, lon) || !Number.isFinite(accuracy) || accuracy <= 0) return
        const fix = { lat, lon, accuracy }
        if (!best || fix.accuracy < best.accuracy) best = fix
        if (fix.accuracy <= 100) {
          if (!stabilize) { finish(fix); return }
          // Give the mobile GPS radio a bounded window to replace its initial estimate.
          latestPrecise = fix
          if (stabilizationTimer === undefined) stabilizationTimer = setTimeout(() => finish(latestPrecise), 2000)
        }
      }, (error) => {
        if (error.code === 1) finish(undefined, 'denied')
        else if (error.code !== 3 && !best) finish(undefined, 'unavailable')
      }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 })
      if (finished) geolocation.clearWatch(id)
    } catch {
      finish(undefined, 'unavailable')
    }
  })
}

/** Fit the full diameter in the measured CSS viewport, with room for floating controls. */
export function radiusZoom(point: Point, radiusKm: number, width = 320, height = 500): number {
  const diameter = Math.max(1, 2 * radiusKm)
  const kmPerWorld = 40075.017 * Math.cos(point.lat * Math.PI / 180)
  const usable = Math.max(1, Math.min(width - 64, height - 144))
  return Math.max(3, Math.min(17, Math.log2(kmPerWorld * usable / (256 * diameter))))
}

export function measuredRadiusZoom(fit: RadiusFit, viewport: { width: number; height: number }): number {
  return fit.zoom ?? radiusZoom(fit.point, fit.radiusKm, viewport.width > 0 ? viewport.width : 320, viewport.height > 0 ? viewport.height : 500)
}

/** GPS opens at neighborhood scale; fitting the search radius is a separate action. */
export function nearbyZoom(point: Point, radiusKm: number): number {
  return Math.min(17, Math.max(14, radiusZoom(point, radiusKm)))
}

/** A metric distance scale using a round 1/2/5 step in at most 92 CSS pixels. */
export function mapScale(point: Point, zoom: number): { meters: number; pixels: number } {
  const metersPerPixel = 40075017 * Math.cos(point.lat * Math.PI / 180) / (256 * 2 ** zoom)
  const max = metersPerPixel * 92
  const magnitude = 10 ** Math.floor(Math.log10(max))
  const meters = [5, 2, 1].map(n => n * magnitude).find(n => n <= max) ?? magnitude
  return { meters, pixels: meters / metersPerPixel }
}

/** Keep the geographic point under a finger fixed while dragging or pinching. */
export function transformView(center: Point, oldZoom: number, requestedZoom: number, from: { x: number; y: number }, to: { x: number; y: number }) {
  const zoom = Math.max(3, Math.min(18, requestedZoom))
  const world = project(center, oldZoom)
  const scale = 2 ** (zoom - oldZoom)
  return { center: unproject((world.x + from.x) * scale - to.x, (world.y + from.y) * scale - to.y, zoom), zoom }
}
