/**
 * "Kako izgledaš", version 2: an approximate body outline from the person's own measurements, how
 * it changed and where it is heading. Pure functions, no React. Sources and limits are in
 * docs/BODY_SILHOUETTE.md.
 *
 * - Body composition: the U.S. Navy circumference method (neck, waist, hips for women). The app
 *   asks for these measurements before showing the outline; the BMI-based estimate (Deurenberg
 *   1991) is only a fallback, marked as such.
 * - The outline follows fat and lean mass separately: fat widens the waist and hips most, lean
 *   mass the shoulders, arms and thighs. Two people of the same weight can look different.
 * - The projection uses the person's own measured trend (a linear fit) with an 80 % prediction
 *   interval once there is enough data; before that only a conditional "if you follow the plan".
 *   Every week stays within safe limits computed from that week's weight.
 * - What changes depends on the goal: losing is mostly fat, gaining partly muscle (by training
 *   experience), recomposition keeps the weight and trades fat for muscle.
 */

export type Sex = 'male' | 'female'
export type GoalType = 'fat_loss' | 'muscle_gain' | 'recomposition' | 'maintenance'
export type Experience = 'beginner' | 'intermediate' | 'advanced'

export interface BodyInput {
  sex: Sex
  heightCm: number
  weightKg: number
  ageYears?: number | null
  waistCm?: number | null
  hipsCm?: number | null
  chestCm?: number | null
  neckCm?: number | null
  /** Set on a projected body: the fat mass to draw, instead of estimating it. */
  fatKg?: number
}

// ---- Body composition ------------------------------------------------------------------------

export interface Composition {
  fatPct: number
  fatKg: number
  leanKg: number
  method: 'navy' | 'bmi' | 'projected'
}

export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100
  return weightKg / (m * m)
}

/** The measurements the Navy method needs, by sex. */
export function navyNeeds(sex: Sex): ('waistCm' | 'neckCm' | 'hipsCm')[] {
  return sex === 'female' ? ['waistCm', 'hipsCm', 'neckCm'] : ['waistCm', 'neckCm']
}

/** U.S. Navy method (metric). Null when the measurements cannot give a sensible value. */
export function navyBodyFat(sex: Sex, heightCm: number, waistCm?: number | null, neckCm?: number | null, hipsCm?: number | null): number | null {
  if (!waistCm || !neckCm) return null
  let fat = NaN
  if (sex === 'male') {
    if (waistCm - neckCm > 0) fat = 495 / (1.0324 - 0.19077 * Math.log10(waistCm - neckCm) + 0.15456 * Math.log10(heightCm)) - 450
  } else if (hipsCm && waistCm + hipsCm - neckCm > 0) {
    fat = 495 / (1.29579 - 0.35004 * Math.log10(waistCm + hipsCm - neckCm) + 0.221 * Math.log10(heightCm)) - 450
  }
  return Number.isFinite(fat) && fat >= 3 && fat <= 60 ? fat : null
}

/** Deurenberg et al. (1991): body fat from BMI, age and sex. A rough estimate only. */
export function bmiBodyFat(sex: Sex, weightKg: number, heightCm: number, ageYears?: number | null): number {
  const fat = 1.2 * bmi(weightKg, heightCm) + 0.23 * (ageYears ?? 30) - 10.8 * (sex === 'male' ? 1 : 0) - 5.4
  return Math.min(55, Math.max(4, fat))
}

export function composition(input: BodyInput): Composition {
  if (input.fatKg !== undefined) {
    const fatKg = Math.min(input.weightKg * 0.6, Math.max(input.weightKg * 0.03, input.fatKg))
    return { fatKg, leanKg: input.weightKg - fatKg, fatPct: (fatKg / input.weightKg) * 100, method: 'projected' }
  }
  const navy = navyBodyFat(input.sex, input.heightCm, input.waistCm, input.neckCm, input.hipsCm)
  const fatPct = navy ?? bmiBodyFat(input.sex, input.weightKg, input.heightCm, input.ageYears)
  const fatKg = (input.weightKg * fatPct) / 100
  return { fatPct, fatKg, leanKg: input.weightKg - fatKg, method: navy !== null ? 'navy' : 'bmi' }
}

// ---- Shape -----------------------------------------------------------------------------------

/** Half-widths of the front outline, as a share of the height. */
export interface BodyShape {
  neck: number
  shoulders: number
  chest: number
  waist: number
  hips: number
  thigh: number
  knee: number
  calf: number
  ankle: number
  upperArm: number
  forearm: number
}
type Level = keyof BodyShape

// A reference body: BMI 22, 18 % fat for men and 28 % for women.
const BASE: Record<Sex, BodyShape> = {
  male: { neck: 0.034, shoulders: 0.122, chest: 0.104, waist: 0.084, hips: 0.094, thigh: 0.05, knee: 0.032, calf: 0.034, ankle: 0.02, upperArm: 0.03, forearm: 0.024 },
  female: { neck: 0.03, shoulders: 0.108, chest: 0.097, waist: 0.075, hips: 0.104, thigh: 0.053, knee: 0.032, calf: 0.034, ankle: 0.019, upperArm: 0.028, forearm: 0.022 },
}
const REF_FAT: Record<Sex, number> = { male: 0.18, female: 0.28 }
// How strongly each level follows fat mass and lean mass.
const FAT_POWER: Record<Level, number> = {
  neck: 0.15, shoulders: 0.05, chest: 0.25, waist: 0.5, hips: 0.35, thigh: 0.3, knee: 0.1, calf: 0.15, ankle: 0.05, upperArm: 0.1, forearm: 0.05,
}
const LEAN_POWER: Record<Level, number> = {
  neck: 0.3, shoulders: 0.35, chest: 0.3, waist: 0.1, hips: 0.15, thigh: 0.35, knee: 0.2, calf: 0.3, ankle: 0.1, upperArm: 0.6, forearm: 0.4,
}
const DEPTH = { waist: 0.75, hips: 0.8, chest: 0.7 } as const

function reference(sex: Sex, heightCm: number) {
  const weight = 22 * (heightCm / 100) ** 2
  return { fatKg: weight * REF_FAT[sex], leanKg: weight * (1 - REF_FAT[sex]) }
}

/** Front half-width from a circumference, for an ellipse of the given depth/width ratio. */
export function halfWidthFromCircumference(circumferenceCm: number, depth: number): number {
  return circumferenceCm / (Math.PI * (1 + depth))
}

function modelShape(sex: Sex, heightCm: number, c: Composition): BodyShape {
  const ref = reference(sex, heightCm)
  const fat = Math.min(4, Math.max(0.3, c.fatKg / ref.fatKg))
  const lean = Math.min(2, Math.max(0.6, c.leanKg / ref.leanKg))
  const base = BASE[sex]
  return Object.fromEntries(
    (Object.keys(base) as Level[]).map((level) => [level, base[level] * fat ** FAT_POWER[level] * lean ** LEAN_POWER[level]]),
  ) as unknown as BodyShape
}

export function bodyShape(input: BodyInput): BodyShape {
  const shape = modelShape(input.sex, input.heightCm, composition(input))
  // A measured circumference wins, within ±40 % of the model (a typo must not draw a cartoon).
  for (const level of ['waist', 'hips', 'chest'] as const) {
    const cm = input[`${level}Cm`]
    if (cm && cm > 0) {
      const measured = halfWidthFromCircumference(cm, DEPTH[level]) / input.heightCm
      shape[level] = Math.min(shape[level] * 1.4, Math.max(shape[level] * 0.6, measured))
    }
  }
  return shape
}

/** The same person with another weight and fat mass; measured circumferences follow the model. */
export function withComposition(input: BodyInput, weightKg: number, fatKg: number): BodyInput {
  const now = modelShape(input.sex, input.heightCm, composition(input))
  const next = { ...input, weightKg, fatKg }
  const then = modelShape(input.sex, input.heightCm, composition(next))
  const scale = (level: 'waist' | 'hips' | 'chest', cm?: number | null) => (cm ? cm * (then[level] / now[level]) : cm)
  return { ...next, waistCm: scale('waist', input.waistCm), hipsCm: scale('hips', input.hipsCm), chestCm: scale('chest', input.chestCm) }
}

// ---- Change by goal --------------------------------------------------------------------------

/** Share of gained weight that is lean mass, by training experience (with training and protein). */
const LEAN_SHARE_OF_GAIN: Record<Experience, number> = { beginner: 0.6, intermediate: 0.45, advanced: 0.3 }
/** Monthly lean-mass gain potential as a share of body weight (Aragon's model, conservative end). */
const LEAN_PER_MONTH: Record<Experience, number> = { beginner: 0.01, intermediate: 0.005, advanced: 0.0025 }
/** Share of lost weight that is fat, when training and eating enough protein. */
const FAT_SHARE_OF_LOSS = 0.8

/** How fat and lean mass change for a weight change over some weeks, following the goal. */
export function splitChange(input: BodyInput, deltaKg: number, weeks: number, goal: GoalType, experience: Experience = 'intermediate'): { fatKg: number; leanKg: number } {
  const potential = LEAN_PER_MONTH[experience] * input.weightKg * (weeks / 4.345)
  // Recomposition and maintenance assume nothing beyond the weight: fat-for-muscle trades do
  // not show on a scale, and drawing them without evidence would flatter the picture.
  if (deltaKg < 0) return { fatKg: deltaKg * FAT_SHARE_OF_LOSS, leanKg: deltaKg * (1 - FAT_SHARE_OF_LOSS) }
  // Muscle is assumed only when gaining is the goal (with training); otherwise gained weight is mostly fat.
  const share = goal === 'muscle_gain' ? LEAN_SHARE_OF_GAIN[experience] : 0.25
  const lean = Math.min(deltaKg * share, potential)
  return { leanKg: lean, fatKg: deltaKg - lean }
}

/** The projected body for a weight after some weeks, by the goal. */
export function projectedBody(input: BodyInput, weightKg: number, weeks: number, goal: GoalType, experience: Experience = 'intermediate'): BodyInput {
  const change = splitChange(input, weightKg - input.weightKg, weeks, goal, experience)
  return withComposition(input, weightKg, composition(input).fatKg + change.fatKg)
}

// ---- Projection ------------------------------------------------------------------------------

const KCAL_PER_KG = 7700
const MAX_LOSS = 0.01   // of the current body weight per week
const MAX_GAIN = 0.005

/** One week's change kept within the safe limits for that week's weight. */
export function safeRate(rate: number, weightKg: number): number {
  return Math.max(-MAX_LOSS * weightKg, Math.min(MAX_GAIN * weightKg, rate))
}

/** The weight after `weeks` at a weekly rate, each week capped by that week's weight; stops at a goal ahead. */
export function simulate(weightKg: number, rate: number, weeks: number, goalWeightKg?: number | null): number {
  const ahead = !!goalWeightKg && (rate < 0 ? goalWeightKg < weightKg : goalWeightKg > weightKg)
  let w = weightKg
  for (let i = 0; i < weeks; i++) {
    w += safeRate(rate, w)
    if (ahead && (rate < 0 ? w <= goalWeightKg! : w >= goalWeightKg!)) return goalWeightKg!
  }
  return w
}

/** Mifflin-St Jeor with a light activity factor: only when the app has no estimate of its own. */
export function estimatedTdee(sex: Sex, weightKg: number, heightCm: number, ageYears: number): number {
  return (10 * weightKg + 6.25 * heightCm - 5 * ageYears + (sex === 'male' ? 5 : -161)) * 1.375
}

/** The weekly change a calorie plan implies, against energy use (the app's, or the formula's). */
export function planRate(kcal: number, tdee: number | null | undefined, body: BodyInput): number {
  const use = tdee ?? estimatedTdee(body.sex, body.weightKg, body.heightCm, body.ageYears ?? 30)
  return ((kcal - use) * 7) / KCAL_PER_KG
}

export interface Trend {
  /** kg per week */
  slope: number
  n: number
  /** Residual standard deviation (kg). */
  s: number
  meanX: number
  sxx: number
  /** The line's weight today (x = 0 is today; x in weeks). */
  today: number
  days: number
}

export const TREND_MIN_POINTS = 4
export const TREND_MIN_DAYS = 21
const TREND_WINDOW_DAYS = 70
export const TREND_MAX_GAP_DAYS = 14

/**
 * A straight line through the person's weights of the last ten weeks (x in weeks, today = 0),
 * once there are at least four weights spanning three weeks; else null.
 */
export function weightTrend(points: { date: string; kg: number }[], today: string): Trend | null {
  const day = (d: string) => Date.parse(`${d}T00:00:00Z`) / 86_400_000
  const t0 = day(today)
  // One value per date (the first given, i.e. the newest when the list is newest first), so a
  // correction on the same day does not count as another weighing.
  const seen = new Set<string>()
  points = points.filter((p) => !seen.has(p.date) && seen.add(p.date))
  const rows = points.map((p) => ({ x: (day(p.date) - t0) / 7, y: p.kg })).filter((p) => p.x <= 0 && p.x >= -TREND_WINDOW_DAYS / 7)
  if (rows.length < TREND_MIN_POINTS) return null
  const xs = rows.map((r) => r.x)
  const days = Math.round((Math.max(...xs) - Math.min(...xs)) * 7)
  if (days < TREND_MIN_DAYS) return null
  const n = rows.length
  const meanX = xs.reduce((a, b) => a + b, 0) / n
  const meanY = rows.reduce((a, r) => a + r.y, 0) / n
  const sxx = rows.reduce((a, r) => a + (r.x - meanX) ** 2, 0)
  const slope = rows.reduce((a, r) => a + (r.x - meanX) * (r.y - meanY), 0) / sxx
  const intercept = meanY - slope * meanX
  const sse = rows.reduce((a, r) => a + (r.y - (intercept + slope * r.x)) ** 2, 0)
  // Only a current trend predicts today: the last weighing within two weeks, and the line's value
  // for today within what the weekly limits allow from that weighing (never 0 kg or a jump).
  const latest = rows.reduce((a, r) => (r.x > a.x ? r : a))
  const gapWeeks = -latest.x
  if (gapWeeks * 7 > TREND_MAX_GAP_DAYS || !Number.isFinite(intercept)) return null
  const sd = Math.sqrt(sse / Math.max(1, n - 2))
  const margin = Math.max(1.5, 2 * sd)  // day-to-day noise of a single weighing
  const low = simulate(latest.y, -Infinity, Math.ceil(gapWeeks)) - margin
  const high = simulate(latest.y, Infinity, Math.ceil(gapWeeks)) + margin
  if (intercept < low || intercept > high || intercept < 25) return null
  return { slope, n, s: sd, meanX, sxx, today: intercept, days }
}

// Student's t, 0.9 quantile (an 80 % two-sided interval), by degrees of freedom.
const T90: [number, number][] = [[1, 3.078], [2, 1.886], [3, 1.638], [4, 1.533], [5, 1.476], [6, 1.44], [7, 1.415], [8, 1.397], [10, 1.372], [15, 1.341], [20, 1.325], [30, 1.31]]
export function t90(df: number): number {
  for (const [d, t] of T90) if (df <= d) return t
  return 1.282
}

/**
 * Where the trend leads after `weeks`: the middle and an 80 % prediction interval for a single
 * weighing then. Every week of each path stays within the safe limits; a goal ahead stops it.
 */
export function trendForecast(trend: Trend, weeks: number, goalWeightKg?: number | null): { mid: number; low: number; high: number } {
  // One time origin for everything: today on the fitted line (x = 0), the horizon `weeks` ahead.
  const start = trend.today
  const half = t90(trend.n - 2) * trend.s * Math.sqrt(1 + 1 / trend.n + (weeks - trend.meanX) ** 2 / trend.sxx)
  const mid = simulate(start, trend.slope, weeks, goalWeightKg)
  const fastest = simulate(start, -Infinity, weeks)
  const slowest = simulate(start, Infinity, weeks)
  // A goal the trend is heading for stops both ends too, not only the middle.
  const ahead = !!goalWeightKg && (trend.slope < 0 ? goalWeightKg < start : goalWeightKg > start)
  const floor = ahead && trend.slope < 0 ? Math.max(fastest, goalWeightKg!) : fastest
  const ceiling = ahead && trend.slope > 0 ? Math.min(slowest, goalWeightKg!) : slowest
  const clampTo = (w: number) => Math.min(ceiling, Math.max(floor, w))
  return { mid, low: clampTo(mid - half), high: clampTo(mid + half) }
}

export function ageOn(birthDate: string | null | undefined, today = new Date()): number | null {
  if (!birthDate) return null
  const born = new Date(`${birthDate}T00:00:00`)
  let age = today.getFullYear() - born.getFullYear()
  if (today.getMonth() < born.getMonth() || (today.getMonth() === born.getMonth() && today.getDate() < born.getDate())) age -= 1
  return age
}

// ---- Drawing --------------------------------------------------------------------------------

export const VIEW_HEIGHT = 220
export const VIEW_WIDTH = 100
const TOP = 6
const H = 208

type Point = [number, number]

/** A smooth closed path through the points (Catmull-Rom as cubic Béziers). */
export function smoothPath(points: Point[], closed = true): string {
  const n = points.length
  const at = (i: number) => points[closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]
  let d = `M${points[0][0].toFixed(2)} ${points[0][1].toFixed(2)}`
  const last = closed ? n : n - 1
  for (let i = 0; i < last; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const c1: Point = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]
    const c2: Point = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]
    d += `C${c1[0].toFixed(2)} ${c1[1].toFixed(2)} ${c2[0].toFixed(2)} ${c2[1].toFixed(2)} ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`
  }
  return closed ? `${d}Z` : d
}

/** The outline as SVG paths: body (torso and legs), the two arms, and the head circle. */
export function outline(shape: BodyShape): { body: string; arms: [string, string]; head: { cx: number; cy: number; r: number } } {
  const cx = VIEW_WIDTH / 2
  const y = (share: number) => TOP + share * H
  const w = (share: number) => share * H
  const legCenter = w(shape.hips) * 0.5
  const leg = (level: 'thigh' | 'knee' | 'calf' | 'ankle') => w(shape[level])
  const right: Point[] = [
    [cx + w(shape.neck), y(0.13)],
    [cx + w(shape.shoulders), y(0.19)],
    [cx + w(shape.chest), y(0.27)],
    [cx + w(shape.waist), y(0.4)],
    [cx + w(shape.hips), y(0.5)],
    [cx + legCenter + leg('thigh'), y(0.58)],
    [cx + legCenter + leg('knee'), y(0.75)],
    [cx + legCenter + leg('calf'), y(0.83)],
    [cx + legCenter + leg('ankle'), y(0.96)],
    [cx + legCenter + leg('ankle') * 0.4, y(1)],
    [cx + Math.max(1.5, legCenter - leg('ankle')), y(0.96)],
    [cx + Math.max(1.5, legCenter - leg('calf') * 0.8), y(0.83)],
    [cx + Math.max(1.5, legCenter - leg('knee')), y(0.75)],
    [cx + Math.max(1.2, legCenter - leg('thigh') * 0.9), y(0.6)],
    [cx + 0.8, y(0.53)],
  ]
  const left = right.map(([x, py]) => [2 * cx - x, py] as Point).reverse()
  const body = smoothPath([...right, ...left])
  const arm = (side: 1 | -1) => {
    const out = (share: number) => cx + side * share
    const shoulder = w(shape.shoulders)
    const upper = w(shape.upperArm)
    const fore = w(shape.forearm)
    const points: Point[] = [
      [out(shoulder - upper * 0.6), y(0.2)],
      [out(shoulder + upper * 0.9), y(0.22)],
      [out(shoulder + upper * 1.1), y(0.33)],
      [out(shoulder + fore * 1.2), y(0.44)],
      [out(shoulder + fore * 0.9), y(0.53)],
      [out(shoulder - fore * 0.3), y(0.53)],
      [out(shoulder - fore * 0.6), y(0.44)],
      [out(shoulder - upper * 0.7), y(0.32)],
    ]
    return smoothPath(side === 1 ? points : points.reverse())
  }
  return { body, arms: [arm(1), arm(-1)], head: { cx, cy: y(0.065), r: H * 0.058 } }
}

/** The goal-form preview: the same person at another weight, the change split by the goal. */
export function atWeight(input: BodyInput, weightKg: number, goal: GoalType = 'fat_loss', experience: Experience = 'intermediate'): BodyInput {
  return projectedBody(input, weightKg, 12, goal, experience)
}
