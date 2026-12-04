import { describe, expect, it } from 'vitest'
import { project, unproject, publicPoint } from './geo'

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
