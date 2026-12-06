import { describe, expect, it } from 'vitest'
import { cameraPoint, vectorStyle, vectorZoom } from './vectorMap'

describe('vector coach map', () => {
  it('uses OpenFreeMap light and dark styles and supports provider overrides', () => {
    expect(vectorStyle(false)).toBe('https://tiles.openfreemap.org/styles/liberty')
    expect(vectorStyle(true)).toBe('https://tiles.openfreemap.org/styles/fiord')
    expect(vectorStyle(false, 'https://example.com/light.json')).toBe('https://example.com/light.json')
    expect(vectorStyle(true, undefined, 'https://example.com/dark.json')).toBe('https://example.com/dark.json')
  })
  it('preserves legacy ground scale across map engines and bounds zoom', () => {
    for (const zoom of [3, 7, 11, 14, 18]) expect(512 * 2 ** vectorZoom(zoom)).toBe(256 * 2 ** zoom)
    expect(vectorZoom(0)).toBe(2)
    expect(vectorZoom(25)).toBe(17)
  })
  it('wraps world copies and clamps latitude before handing coordinates to the parent', () => {
    expect(cameraPoint(380, 44)).toEqual({ lon: 20, lat: 44 })
    expect(cameraPoint(-380, -90)).toEqual({ lon: -20, lat: -85 })
    expect(cameraPoint(180, 90)).toEqual({ lon: -180, lat: 85 })
    expect(cameraPoint(20.45678, 44.81234).lon).toBeCloseTo(20.45678, 8)
  })
})
