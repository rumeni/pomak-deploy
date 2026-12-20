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
  it('shows the abductors from the front and from behind, with every abduction exercise', () => {
    for (const figure of Object.values(FIGURES)) for (const side of [figure.front, figure.back]) expect(side.zones.some((z)=>z.region==='gluteMed')).toBe(true)
    expect(muscleRegions('glutes').gluteMed).toEqual(expect.arrayContaining(['hip-abduction','cable-hip-abduction','band-lateral-walk']))
  })
  it('places the trapezius inside the back crop for both figures, never under shoulders', () => {
    for (const figure of ['male', 'female'] as const) {
      const traps = FIGURES[figure].back.zones.filter(z => z.region === 'traps')
      expect(traps).toHaveLength(1)
      expect(traps[0].muscle).toBe('back')
      expect(figureBox(figure, 'back', 'back')[1]).toBeLessThanOrEqual(84)
    }
    expect(muscleRegions('shoulders').traps).toBeUndefined()
    expect(muscleRegions('back').traps).toEqual(['shrug', 'barbell-shrug', 'upright-row', 'dumbbell-upright-row', 'cable-upright-row'])
    expect(sideForRegion('traps', 'front')).toBe('back')
  })
  it('keeps the crop and preferred side aligned with the selected muscle', () => {
    expect(figureBox('female','front','')).toEqual([0,0,390,730])
    expect(figureBox('male','front','chest')[3]).toBeLessThan(710)
    expect(sideForGroup('glutes')).toBe('back')
    expect(sideForRegion('hamstrings','front')).toBe('back')
    expect(sideForRegion('upper','back')).toBe('front')
  })
})
