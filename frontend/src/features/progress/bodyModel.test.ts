import { describe, expect, it } from 'vitest'

import { ageOn, atWeight, bodyShape, bmi, estimatedTdee, outline, projectedRange, smoothPath, weeklyRate, type BodyInput } from './bodyModel'

const man: BodyInput = { sex: 'male', heightCm: 180, weightKg: 90 }

describe('the body outline', () => {
  it('gets wider with weight, most at the waist', () => {
    const light = bodyShape({ ...man, weightKg: 70 })
    const heavy = bodyShape({ ...man, weightKg: 110 })
    expect(heavy.waist).toBeGreaterThan(light.waist)
    expect(heavy.waist / light.waist).toBeGreaterThan(heavy.shoulders / light.shoulders)
  })

  it('uses a measured waist, within reason', () => {
    const model = bodyShape(man).waist
    expect(bodyShape({ ...man, waistCm: 80 }).waist).toBeLessThan(model)
    // A typo (8 instead of 80 cm) cannot draw a cartoon: at most 40 % off the model.
    expect(bodyShape({ ...man, waistCm: 8 }).waist).toBeCloseTo(model * 0.6, 5)
    expect(bodyShape({ ...man, waistCm: 400 }).waist).toBeCloseTo(model * 1.4, 5)
  })

  it('keeps measured circumferences in step when the weight changes', () => {
    const lighter = atWeight({ ...man, waistCm: 100 }, 80)
    expect(lighter.waistCm!).toBeLessThan(100)
    expect(lighter.weightKg).toBe(80)
  })

  it('draws closed paths with no invalid numbers', () => {
    const { body, arms, head } = outline(bodyShape({ sex: 'female', heightCm: 165, weightKg: 60 }))
    for (const d of [body, ...arms]) {
      expect(d.startsWith('M')).toBe(true)
      expect(d).not.toMatch(/NaN|Infinity/)
    }
    expect(body.endsWith('Z')).toBe(true)
    expect(head.r).toBeGreaterThan(0)
    expect(smoothPath([[0, 0], [10, 0], [10, 10]])).toMatch(/^M0\.00 0\.00C.*Z$/)
  })
})

describe('where the weight is heading', () => {
  it('follows the calorie target against the app’s own estimate of energy use', () => {
    const { rate, source } = weeklyRate({ ...man, plan: { kcal: 2300, mode: 'app', tdee: 2850 } })
    expect(source).toBe('plan')
    expect(rate).toBeCloseTo(-0.5, 1)  // 550 kcal a day under
  })

  it('a coach’s target says so, and without an estimate uses a cautious formula', () => {
    const { rate, source } = weeklyRate({ ...man, ageYears: 35, plan: { kcal: 2100, mode: 'coach' } })
    expect(source).toBe('coach_plan')
    expect(rate).toBeCloseTo(((2100 - estimatedTdee('male', 90, 180, 35)) * 7) / 7700, 5)
  })

  it('never faster than 1 % of body weight a week (or 0,5 % gaining)', () => {
    expect(weeklyRate({ ...man, plan: { kcal: 800, mode: 'manual', tdee: 3000 } }).rate).toBeCloseTo(-0.9, 5)
    expect(weeklyRate({ ...man, plan: { kcal: 4500, mode: 'manual', tdee: 2500 } }).rate).toBeCloseTo(0.45, 5)
  })

  it('without a target, a safe pace toward the weight goal; without either, nothing', () => {
    expect(weeklyRate({ ...man, goalWeightKg: 80 })).toEqual({ rate: -0.45, source: 'goal' })
    expect(weeklyRate({ ...man })).toEqual({ rate: 0, source: 'none' })
    expect(weeklyRate({ ...man, goalWeightKg: 90.2 }).source).toBe('none')
  })

  it('is always a range, and stops at the goal', () => {
    const [low, high] = projectedRange(90, -0.5, 12)
    expect(low).toBeCloseTo(83.4, 5)   // the faster end
    expect(high).toBeCloseTo(86.4, 5)  // the slower end
    expect(projectedRange(90, -0.5, 24, 85)).toEqual([85, 85])
    expect(projectedRange(90, 0, 12)).toEqual([90, 90])
  })

  it('ignores a goal that lies the other way', () => {
    // A deficit with a higher goal: still a loss, never a jump to the goal.
    const [low, high] = projectedRange(90, -0.5, 4, 100)
    expect(high).toBeLessThan(90)
    expect(low).toBeGreaterThan(87)
  })

  it('keeps even the faster end within the safe limits', () => {
    // The capped loss of 0,9 kg a week (1 % of 90 kg) stays 0,9 at the faster end, not 0,99.
    expect(projectedRange(90, -0.9, 4)[0]).toBeCloseTo(86.4, 5)
    expect(projectedRange(90, 0.45, 4)[1]).toBeCloseTo(91.8, 5)
  })
})

describe('helpers', () => {
  it('BMI and age', () => {
    expect(bmi(81, 180)).toBeCloseTo(25, 5)
    expect(ageOn('1990-12-16', new Date(2026, 11, 15))).toBe(35)
    expect(ageOn('1990-12-15', new Date(2026, 11, 15))).toBe(36)
    expect(ageOn(null)).toBeNull()
  })
})
