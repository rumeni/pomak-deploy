import { describe, expect, it } from 'vitest'

import { bboxParam, clusterPins, ratingLabel, referencePoint } from './discovery'

describe('the visible map area as a query', () => {
  it('rounds outward to about 100 m so coaches at the edge stay inside', () => {
    expect(bboxParam({ south: 45.21234, west: 19.71234, north: 45.29876, east: 19.98765 })).toBe('45.212,19.712,45.299,19.988')
  })

  it('clamps to the poles, wraps longitudes and treats a view wider than the world as the whole world', () => {
    expect(bboxParam({ south: -89, west: 170, north: 89, east: 190 })).toBe('-85,170,85,-170')
    expect(bboxParam({ south: -10, west: -300, north: 10, east: 300 })).toBe('-10,-180,10,180')
  })
})

describe('where distances are measured from', () => {
  it('prefers the user location, else the map center, rounded to 3 decimals', () => {
    expect(referencePoint({ lat: 45.25541, lon: 19.84528 }, { lat: 1, lon: 1 })).toEqual({ lat: 45.255, lon: 19.845 })
    expect(referencePoint(null, { lat: 44.81649, lon: 20.46012 })).toEqual({ lat: 44.816, lon: 20.46 })
    expect(referencePoint(null, null)).toBeNull()
  })
})

describe('markers that are too close on screen', () => {
  it('merge into one cluster at their average position; distant ones stay apart', () => {
    const clusters = clusterPins([{ id: 'a', x: 100, y: 100 }, { id: 'b', x: 120, y: 110 }, { id: 'c', x: 300, y: 300 }])
    expect(clusters).toEqual([{ ids: ['a', 'b'], x: 110, y: 105 }, { ids: ['c'], x: 300, y: 300 }])
  })

  it('zooming in (pins further apart on screen) splits a cluster', () => {
    expect(clusterPins([{ id: 'a', x: 100, y: 100 }, { id: 'b', x: 200, y: 100 }])).toHaveLength(2)
  })
})

describe('rating label', () => {
  it('always has one decimal, or nothing without reviews', () => {
    expect(ratingLabel(4.75, 'sr-Latn')).toBe('4,8')
    expect(ratingLabel(5, 'en')).toBe('5.0')
    expect(ratingLabel(null, 'sr-Latn')).toBeNull()
  })
})
