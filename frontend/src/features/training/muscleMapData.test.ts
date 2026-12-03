import { describe, expect, it } from 'vitest'
import { FIGURES, GROUPS, figureBox, sideForGroup, sideForRegion } from './muscleMapData'
import { muscleRegions } from './muscleRegions'

describe('anatomy map data', () => {
  it('provides four independently traced figure views and every group', () => {
    expect(FIGURES.male.front.zones).not.toBe(FIGURES.female.front.zones)
    for (const figure of Object.values(FIGURES)) {
      const groups = new Set([...figure.front.zones,...figure.back.zones].map(z=>z.muscle))
      expect(GROUPS.every(m=>groups.has(m))).toBe(true)
      for (const z of [...figure.front.zones,...figure.back.zones]) {
        if (z.region) expect(muscleRegions(z.muscle)[z.region]?.length).toBeGreaterThan(0)
        expect(z.path).toMatch(/^M[\s\S]*[CQ][\s\S]*Z$/)
        expect(z.hitPadding).toBeGreaterThanOrEqual(3)
        expect(z.hitPadding).toBeLessThanOrEqual(5)
      }
    }
  })
  it('keeps the crop and preferred side aligned with the selected muscle', () => {
    expect(figureBox('female','front','')).toEqual([0,0,390,730])
    expect(figureBox('male','front','chest')[3]).toBeLessThan(710)
    expect(sideForGroup('glutes')).toBe('back')
    expect(sideForRegion('hamstrings','front')).toBe('back')
    expect(sideForRegion('upper','back')).toBe('front')
  })
})
