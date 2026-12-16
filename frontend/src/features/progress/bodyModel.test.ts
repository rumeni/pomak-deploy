import { describe, expect, it } from 'vitest'

import {
  ageOn, bmi, bmiBodyFat, bodyShape, composition, navyBodyFat, outline, planRate, projectedBody, safeRate, simulate,
  smoothPath, splitChange, t90, trendForecast, weightTrend, withComposition, type BodyInput,
} from './bodyModel'

const man: BodyInput = { sex: 'male', heightCm: 180, weightKg: 90, waistCm: 92, neckCm: 40, ageYears: 35 }
const woman: BodyInput = { sex: 'female', heightCm: 165, weightKg: 65, waistCm: 75, hipsCm: 100, neckCm: 33, ageYears: 30 }

describe('body composition', () => {
  it('the Navy method gives known values', () => {
    // Worked by hand from the published formulas: 180 cm man, waist 92, neck 40 → 19,8 %; 165 cm woman 75/100/33 → 29,4 %.
    expect(navyBodyFat('male', 180, 92, 40)).toBeCloseTo(19.8, 1)
    expect(navyBodyFat('female', 165, 75, 33, 100)).toBeCloseTo(29.4, 1)
  })

  it('refuses measurements that cannot be right, instead of guessing', () => {
    expect(navyBodyFat('male', 180, 40, 45)).toBeNull()      // neck wider than waist
    expect(navyBodyFat('female', 165, 75, 33)).toBeNull()    // hips needed for women
    expect(navyBodyFat('male', 180, null, 40)).toBeNull()
  })

  it('without the measurements falls back to a rough BMI estimate, marked as such', () => {
    const c = composition({ sex: 'male', heightCm: 180, weightKg: 90 })
    expect(c.method).toBe('bmi')
    expect(c.fatPct).toBeCloseTo(bmiBodyFat('male', 90, 180, null), 5)
    expect(composition(man).method).toBe('navy')
  })

  it('two people of the same weight look different: more fat is a wider waist, more muscle wider shoulders', () => {
    const lean = bodyShape({ ...man, waistCm: undefined, fatKg: 9 })   // 10 % fat
    const soft = bodyShape({ ...man, waistCm: undefined, fatKg: 27 })  // 30 % fat
    expect(soft.waist).toBeGreaterThan(lean.waist)
    expect(lean.shoulders).toBeGreaterThan(soft.shoulders)
    expect(lean.upperArm).toBeGreaterThan(soft.upperArm)
  })

  it('a measured waist wins, within reason', () => {
    const model = bodyShape({ ...man, waistCm: null }).waist
    expect(bodyShape({ ...man, waistCm: 8 }).waist).toBeCloseTo(model * 0.6, 5)
    expect(bodyShape({ ...man, waistCm: 400 }).waist).toBeCloseTo(model * 1.4, 5)
  })
})

describe('what changes, by goal', () => {
  it('losing is mostly fat', () => {
    expect(splitChange(man, -5, 12, 'fat_loss')).toEqual({ fatKg: -4, leanKg: expect.closeTo(-1, 5) })
  })

  it('gaining is partly muscle, limited by experience and time', () => {
    const beginner = splitChange(man, 4, 12, 'muscle_gain', 'beginner')
    const advanced = splitChange(man, 4, 12, 'muscle_gain', 'advanced')
    expect(beginner.leanKg).toBeGreaterThan(advanced.leanKg)
    expect(advanced.leanKg).toBeLessThanOrEqual(90 * 0.0025 * (12 / 4.345) + 1e-9)
    expect(beginner.fatKg + beginner.leanKg).toBeCloseTo(4, 5)
  })

  it('recomposition or maintenance at a flat weight draws no change: nothing is assumed without evidence', () => {
    for (const goal of ['recomposition', 'maintenance'] as const) {
      expect(splitChange(man, 0, 12, goal)).toEqual({ fatKg: 0, leanKg: 0 })
      expect(bodyShape(projectedBody(man, 90, 12, goal))).toEqual(bodyShape(withComposition(man, 90, composition(man).fatKg)))
    }
  })

  it('gaining without a muscle goal is mostly fat', () => {
    expect(splitChange(man, 4, 12, 'maintenance').leanKg).toBeCloseTo(1, 5)
  })

  it('a projected body keeps measured circumferences in step', () => {
    const lighter = withComposition(man, 85, composition(man).fatKg - 4)
    expect(lighter.waistCm!).toBeLessThan(92)
    expect(composition(lighter).method).toBe('projected')
  })
})

describe('the safe limits follow the weight of each week', () => {
  it('one week at most 1 % losing, 0,5 % gaining', () => {
    expect(safeRate(-5, 90)).toBeCloseTo(-0.9, 5)
    expect(safeRate(5, 90)).toBeCloseTo(0.45, 5)
  })

  it('a long period compounds on the lower weight, not the starting one', () => {
    // 52 weeks at the cap: 90 · 0,99^52, not 90 − 52 · 0,9.
    expect(simulate(90, -10, 52)).toBeCloseTo(90 * 0.99 ** 52, 5)
  })

  it('stops at a goal ahead and ignores a goal the other way', () => {
    expect(simulate(90, -0.5, 30, 85)).toBe(85)
    expect(simulate(90, -0.5, 4, 100)).toBeCloseTo(88, 5)
  })

  it('a calorie plan against energy use', () => {
    expect(planRate(2300, 2850, man)).toBeCloseTo(-0.5, 1)
  })
})

describe('the forecast from the person’s own trend', () => {
  const today = '2027-01-31'
  const series = (days: number[], start: number, perWeek: number, noise: number[] = []) =>
    days.map((d, i) => ({ date: new Date(Date.parse(`${today}T00:00:00Z`) - d * 86_400_000).toISOString().slice(0, 10), kg: start - perWeek * ((days[0] - d) / 7) + (noise[i] ?? 0) }))

  it('needs at least four weighings over three weeks', () => {
    expect(weightTrend(series([20, 14, 7], 90, 0.5), today)).toBeNull()        // three
    expect(weightTrend(series([15, 10, 5, 0], 90, 0.5), today)).toBeNull()     // 15 days
    expect(weightTrend(series([28, 21, 14, 7, 0], 90, 0.5), today)).not.toBeNull()
  })

  it('finds the weekly change and ignores weighings older than ten weeks', () => {
    const trend = weightTrend([...series([28, 21, 14, 7, 0], 90, 0.5), { date: '2026-06-01', kg: 120 }], today)!
    expect(trend.slope).toBeCloseTo(-0.5, 5)
    expect(trend.days).toBe(28)
  })

  it('the range is a prediction interval: wider with noisier data and further out', () => {
    const steady = weightTrend(series([28, 21, 14, 7, 0], 90, 0.5, [0, 0.1, -0.1, 0.1, 0]), today)!
    const noisy = weightTrend(series([28, 21, 14, 7, 0], 90, 0.5, [0, 1.2, -1.1, 0.9, 0]), today)!
    const width = (tr: typeof steady, weeks: number) => { const f = trendForecast(tr, weeks); return f.high - f.low }
    expect(width(noisy, 8)).toBeGreaterThan(width(steady, 8))
    expect(width(steady, 16)).toBeGreaterThan(width(steady, 4))
    const f = trendForecast(steady, 8)
    expect(f.low).toBeLessThan(f.mid)
    expect(f.high).toBeGreaterThan(f.mid)
  })

  it('a perfectly straight series still has a sensible range, inside the safe limits', () => {
    const exact = weightTrend(series([28, 21, 14, 7, 0], 90, 0.5), today)!
    const f = trendForecast(exact, 12)
    expect(f.low).toBeGreaterThanOrEqual(simulate(exact.today, -Infinity, 12) - 1e-9)
    expect(f.high).toBeLessThanOrEqual(simulate(exact.today, Infinity, 12) + 1e-9)
    expect(t90(3)).toBeCloseTo(1.638, 3)
  })
})

describe('forecast review fixes', () => {
  it('is centred on the fitted line from today', () => {
    // 90, 89,5, 89, 88,5 kg weekly, ending two weeks before today: the line is at 87,5 today
    // and at 85,5 four weeks on.
    const today = '2027-02-07'
    const points = [['2027-01-03', 90], ['2027-01-10', 89.5], ['2027-01-17', 89], ['2027-01-24', 88.5]].map(([date, kg]) => ({ date: date as string, kg: kg as number }))
    const trend = weightTrend(points, today)!
    expect(trend.today).toBeCloseTo(87.5, 5)
    const f = trendForecast(trend, 4)
    expect(f.mid).toBeCloseTo(85.5, 5)
    expect(f.low).toBeLessThanOrEqual(f.mid)
    expect(f.high).toBeGreaterThanOrEqual(f.mid)
  })

  it('no forecast from old data or a line that runs off to an impossible weight', () => {
    // 100, 90, 80, 70 kg ending seven weeks ago: the line would say 0 kg today.
    const today = '2027-03-01'
    const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
    expect(weightTrend([70, 63, 56, 49].map((d, i) => ({ date: day(d), kg: 100 - 10 * i })), today)).toBeNull()
    // Recent, but the line's today is far beyond what the weekly limits allow from the last weighing.
    expect(weightTrend([28, 21, 14, 7].map((d, i) => ({ date: day(d), kg: 100 - 6 * i })), today)).toBeNull()
  })

  it('a goal ahead stops both ends of the range, not only the middle', () => {
    const today = '2027-01-31'
    const day = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
    const noisy = [0, 7, 14, 21, 28].map((d, i) => ({ date: day(d), kg: 88 + d / 14 + [0.9, -0.8, 0.7, -0.6, 0.5][i] }))
    const f = trendForecast(weightTrend(noisy, today)!, 12, 87)
    expect(f.low).toBeGreaterThanOrEqual(87)
    expect(f.mid).toBeGreaterThanOrEqual(87)
  })

  it('a same-day correction is not another weighing', () => {
    const today = '2027-01-31'
    const twice = [{ date: '2027-01-31', kg: 88 }, { date: '2027-01-31', kg: 88.4 }, { date: '2027-01-10', kg: 89 }, { date: '2027-01-10', kg: 89.2 }]
    expect(weightTrend(twice, today)).toBeNull()  // two dates, not four weighings
  })
})

describe('drawing and helpers', () => {
  it('closed paths with no invalid numbers, for both sexes and extremes', () => {
    for (const body of [man, woman, { ...man, weightKg: 45 }, { ...woman, weightKg: 160 }]) {
      const { body: d, arms } = outline(bodyShape(body))
      for (const path of [d, ...arms]) expect(path).not.toMatch(/NaN|Infinity/)
    }
    expect(smoothPath([[0, 0], [10, 0], [10, 10]])).toMatch(/^M0\.00 0\.00C.*Z$/)
  })

  it('BMI and age', () => {
    expect(bmi(81, 180)).toBeCloseTo(25, 5)
    expect(ageOn('1990-12-16', new Date(2026, 11, 15))).toBe(35)
    expect(ageOn(null)).toBeNull()
  })
})
