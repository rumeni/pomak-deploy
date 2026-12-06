import type { Point } from './geo'

export function vectorStyle(dark: boolean, light?: string, night?: string): string {
  return dark ? night || 'https://tiles.openfreemap.org/styles/fiord' : light || 'https://tiles.openfreemap.org/styles/liberty'
}

/** MapLibre uses a 512px world at zoom 0; the original camera uses 256px. */
export function vectorZoom(zoom: number): number { return Math.max(2, Math.min(17, zoom - 1)) }

export function cameraPoint(lng: number, lat: number): Point {
  return { lon: ((lng + 180) % 360 + 360) % 360 - 180, lat: Math.max(-85, Math.min(85, lat)) }
}
