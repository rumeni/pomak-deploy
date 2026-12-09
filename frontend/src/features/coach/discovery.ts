import type { Point } from './geo'

export type Bounds = { south: number; west: number; north: number; east: number }

/** The visible map area as the API's `bbox`, widened to 3 decimals (about 100 m) so small camera
 * jitter reuses the same query and every coach at the edge stays inside. */
export function bboxParam(b: Bounds): string {
  const down = (v: number) => Math.floor(v * 1000) / 1000
  const up = (v: number) => Math.ceil(v * 1000) / 1000
  const lat = (v: number) => Math.max(-85, Math.min(85, v))
  // A view wider than the world (zoomed far out) is the whole world.
  const whole = b.east - b.west >= 360
  const lon = (v: number) => ((v + 180) % 360 + 360) % 360 - 180
  const west = whole ? -180 : lon(b.west)
  const east = whole ? 180 : lon(b.east)
  return [down(lat(b.south)), down(west), up(lat(b.north)), up(east)].join(',')
}

/** The point distances are measured from: the user's GPS when known, else the map center (rounded). */
export function referencePoint(gps: Point | null, center: Point | null): Point | null {
  const point = gps ?? center
  if (!point) return null
  return { lat: Math.round(point.lat * 1000) / 1000, lon: Math.round(point.lon * 1000) / 1000 }
}

export type ScreenPin = { id: string; x: number; y: number }
export type Cluster = { ids: string[]; x: number; y: number }

/** Pins closer than `cell` CSS pixels on screen become one cluster (positioned at their average). */
export function clusterPins(pins: ScreenPin[], cell = 52): Cluster[] {
  const clusters: (Cluster & { sx: number; sy: number })[] = []
  for (const pin of pins) {
    const near = clusters.find((c) => Math.abs(c.x - pin.x) < cell && Math.abs(c.y - pin.y) < cell)
    if (near) {
      near.ids.push(pin.id)
      near.sx += pin.x
      near.sy += pin.y
      near.x = near.sx / near.ids.length
      near.y = near.sy / near.ids.length
    } else {
      clusters.push({ ids: [pin.id], x: pin.x, y: pin.y, sx: pin.x, sy: pin.y })
    }
  }
  return clusters.map(({ ids, x, y }) => ({ ids, x, y }))
}

/** "4,8" style average for display, or null without reviews. */
export function ratingLabel(average: number | null | undefined, locale: string): string | null {
  return average == null ? null : average.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
}
