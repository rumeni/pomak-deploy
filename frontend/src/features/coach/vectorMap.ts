import type { Point } from './geo'

export function vectorStyle(dark: boolean, light?: string, night?: string): string {
  return dark ? night || 'https://tiles.openfreemap.org/styles/fiord' : light || 'https://tiles.openfreemap.org/styles/liberty'
}

/** MapLibre uses a 512px world at zoom 0; the original camera uses 256px. */
export function vectorZoom(zoom: number): number { return Math.max(2, Math.min(17, zoom - 1)) }

export function cameraPoint(lng: number, lat: number): Point {
  return { lon: ((lng + 180) % 360 + 360) % 360 - 180, lat: Math.max(-85, Math.min(85, lat)) }
}

/** Only collapse labels explicitly combining Latin and non-Latin names. */
export function singleNameField(field: unknown): boolean {
  const text = JSON.stringify(field) ?? ''
  return text.includes('name:latin') && text.includes('name:nonlatin')
}
