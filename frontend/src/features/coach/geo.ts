export type Point = { lat: number; lon: number }
export const SERBIA: Point = { lat: 44.1, lon: 20.8 }
export const RADII = [1, 5, 10, 25, 50] as const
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

export function currentPoint(): Promise<Point> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) { reject(new Error('unavailable')); return }
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      const point = publicPoint(coords.latitude, coords.longitude)
      if (point) resolve(point)
      else reject(new Error('invalid'))
    }, reject, { enableHighAccuracy: false, timeout: 12000, maximumAge: 60000 })
  })
}
