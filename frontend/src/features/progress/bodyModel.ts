/**
 * "Kako izgledaš": an approximate body outline from height, weight and sex (and, when measured,
 * waist, hips and chest), and where the weight is heading as a range. Pure functions, no React.
 *
 * Not a measurement and not a promise: the outline is a simple drawing, and the projection is
 * always a range from the person's own calorie target (or a cautious default), within safe rates.
 */

export type Sex = 'male' | 'female'

export interface BodyInput {
  sex: Sex
  heightCm: number
  weightKg: number
  waistCm?: number | null
  hipsCm?: number | null
  chestCm?: number | null
}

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

// At a BMI of 22, and how strongly each level follows the BMI (fat goes to the waist first).
const BASE: Record<Sex, BodyShape> = {
  male: { neck: 0.034, shoulders: 0.122, chest: 0.104, waist: 0.084, hips: 0.094, thigh: 0.05, knee: 0.032, calf: 0.034, ankle: 0.02, upperArm: 0.03, forearm: 0.024 },
  female: { neck: 0.03, shoulders: 0.108, chest: 0.097, waist: 0.075, hips: 0.104, thigh: 0.053, knee: 0.032, calf: 0.034, ankle: 0.019, upperArm: 0.028, forearm: 0.022 },
}
const POWER: Record<Level, number> = {
  neck: 0.3, shoulders: 0.22, chest: 0.55, waist: 1.0, hips: 0.7, thigh: 0.65, knee: 0.35, calf: 0.4, ankle: 0.2, upperArm: 0.55, forearm: 0.4,
}
// Depth as a share of width for a measured circumference (an ellipse): waist, hips, chest.
const DEPTH = { waist: 0.75, hips: 0.8, chest: 0.7 } as const

export function bmi(weightKg: number, heightCm: number): number {
  const m = heightCm / 100
  return weightKg / (m * m)
}

/** Front half-width from a circumference, for an ellipse of the given depth/width ratio. */
export function halfWidthFromCircumference(circumferenceCm: number, depth: number): number {
  // C ≈ π (a + b) with b = depth · a.
  return circumferenceCm / (Math.PI * (1 + depth))
}

export function bodyShape(input: BodyInput): BodyShape {
  const ratio = Math.min(45, Math.max(15, bmi(input.weightKg, input.heightCm))) / 22
  const base = BASE[input.sex]
  const shape = Object.fromEntries(
    (Object.keys(base) as Level[]).map((level) => [level, base[level] * ratio ** POWER[level]]),
  ) as unknown as BodyShape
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

/** The same body at another weight: measured circumferences scale with the model. */
export function atWeight(input: BodyInput, weightKg: number): BodyInput {
  const scale = (level: 'waist' | 'hips' | 'chest', cm?: number | null) => {
    if (!cm) return cm
    const now = BASE[input.sex][level] * (Math.min(45, Math.max(15, bmi(input.weightKg, input.heightCm))) / 22) ** POWER[level]
    const then = BASE[input.sex][level] * (Math.min(45, Math.max(15, bmi(weightKg, input.heightCm))) / 22) ** POWER[level]
    return cm * (then / now)
  }
  return { ...input, weightKg, waistCm: scale('waist', input.waistCm), hipsCm: scale('hips', input.hipsCm), chestCm: scale('chest', input.chestCm) }
}

// ---- Projection ------------------------------------------------------------------------------

export type RateSource = 'plan' | 'coach_plan' | 'goal' | 'none'

export interface PlanInput {
  kcal: number
  mode: 'app' | 'manual' | 'coach'
  /** Maintenance energy from the app's estimate, when there is one. */
  tdee?: number | null
}

export interface ProjectionInput {
  sex: Sex
  heightCm: number
  weightKg: number
  ageYears?: number | null
  plan?: PlanInput | null
  goalWeightKg?: number | null
}

const KCAL_PER_KG = 7700
const MAX_LOSS = 0.01   // of body weight per week
const MAX_GAIN = 0.005

/** Mifflin-St Jeor with a light activity factor: only when the app has no estimate of its own. */
export function estimatedTdee(sex: Sex, weightKg: number, heightCm: number, ageYears: number): number {
  const bmr = 10 * weightKg + 6.25 * heightCm - 5 * ageYears + (sex === 'male' ? 5 : -161)
  return bmr * 1.375
}

/** Any weekly change kept within the safe limits (1 % of body weight losing, 0,5 % gaining). */
export function safeRate(rate: number, weightKg: number): number {
  return Math.max(-MAX_LOSS * weightKg, Math.min(MAX_GAIN * weightKg, rate))
}

/** Expected change in kg per week (negative: losing), and where it comes from. */
export function weeklyRate(input: ProjectionInput): { rate: number; source: RateSource } {
  const clamp = (rate: number) => safeRate(rate, input.weightKg)
  if (input.plan) {
    const tdee = input.plan.tdee ?? estimatedTdee(input.sex, input.weightKg, input.heightCm, input.ageYears ?? 30)
    const rate = ((input.plan.kcal - tdee) * 7) / KCAL_PER_KG
    return { rate: clamp(rate), source: input.plan.mode === 'coach' ? 'coach_plan' : 'plan' }
  }
  if (input.goalWeightKg && Math.abs(input.goalWeightKg - input.weightKg) >= 0.5) {
    const losing = input.goalWeightKg < input.weightKg
    return { rate: clamp((losing ? -0.005 : 0.0025) * input.weightKg), source: 'goal' }
  }
  return { rate: 0, source: 'none' }
}

/**
 * Where the weight is likely to be after `weeks`: a range, never one number. People rarely keep
 * a plan exactly, so the slower end is well below the plan; the faster end a little above it. A
 * weight goal is not passed: whoever reaches it keeps it.
 */
export function projectedRange(weightKg: number, rate: number, weeks: number, goalWeightKg?: number | null): [number, number] {
  if (!rate) return [weightKg, weightKg]
  // The faster end stays within the safe limits too.
  const ends = [weightKg + rate * 0.6 * weeks, weightKg + safeRate(rate * 1.1, weightKg) * weeks]
  // A goal stops the change only when it lies the way the weight is going.
  const ahead = !!goalWeightKg && (rate < 0 ? goalWeightKg < weightKg : goalWeightKg > weightKg)
  const limit = (w: number) => {
    if (!ahead) return w
    return rate < 0 ? Math.max(goalWeightKg!, w) : Math.min(goalWeightKg!, w)
  }
  const [a, b] = ends.map(limit)
  return [Math.min(a, b), Math.max(a, b)]
}

export function ageOn(birthDate: string | null | undefined, today = new Date()): number | null {
  if (!birthDate) return null
  const born = new Date(`${birthDate}T00:00:00`)
  let age = today.getFullYear() - born.getFullYear()
  const beforeBirthday = today.getMonth() < born.getMonth() || (today.getMonth() === born.getMonth() && today.getDate() < born.getDate())
  if (beforeBirthday) age -= 1
  return age
}

// ---- Drawing --------------------------------------------------------------------------------

export const VIEW_HEIGHT = 220
export const VIEW_WIDTH = 100
const TOP = 6
const H = 208 // body height in view units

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
  // Right half, top to bottom along the outside, then back up the inside of the leg.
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
