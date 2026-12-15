import { useAuth } from '../../lib/auth'
import { useMeasurements, type Measurement, type MeasurementKind } from './api'
import { ageOn, navyNeeds, type BodyInput, type Sex } from './bodyModel'

const CIRCUMFERENCES = ['waist', 'hips', 'chest', 'neck'] as const
export type NeededMeasurement = 'weight' | 'waist' | 'hips' | 'neck'

/** The latest value on or before a day (lists are newest first). */
function asOf(rows: Measurement[] | undefined, day: string): number | null {
  const row = rows?.find((r) => r.measured_on <= day)
  return row ? Number(row.value) : null
}

/**
 * The person's body measurements, loaded only when `enabled` (after the person opted in).
 * `bodyOn(day)` is the body as it was measured on that day; `missing` what the outline needs.
 */
export function useBodyData(enabled: boolean) {
  const { me } = useAuth()
  const weight = useMeasurements('weight', enabled)
  const lists = {
    waist: useMeasurements('waist', enabled),
    hips: useMeasurements('hips', enabled),
    chest: useMeasurements('chest', enabled),
    neck: useMeasurements('neck', enabled),
  } satisfies Record<(typeof CIRCUMFERENCES)[number], unknown>
  const loading = weight.isLoading || Object.values(lists).some((q) => q.isLoading)
  const sex = (me?.profile.sex || '') as Sex | ''
  const heightCm = me?.profile.height_cm ? Number(me.profile.height_cm) : null
  const ageYears = ageOn(me?.profile.birth_date)
  const today = new Date().toISOString().slice(0, 10)

  const bodyOn = (day: string): BodyInput | null => {
    const weightKg = asOf(weight.data, day)
    if (!sex || !heightCm || !weightKg) return null
    return {
      sex, heightCm, weightKg, ageYears,
      waistCm: asOf(lists.waist.data, day), hipsCm: asOf(lists.hips.data, day),
      chestCm: asOf(lists.chest.data, day), neckCm: asOf(lists.neck.data, day),
    }
  }

  const now = bodyOn(today)
  const missingProfile = [!sex && 'sex', !heightCm && 'height'].filter(Boolean) as ('sex' | 'height')[]
  const missing: NeededMeasurement[] = []
  if (!weight.data?.length) missing.push('weight')
  for (const need of sex ? navyNeeds(sex) : ['waistCm', 'neckCm'] as const) {
    const kind = need.replace('Cm', '') as 'waist' | 'hips' | 'neck'
    if (!lists[kind].data?.length) missing.push(kind)
  }
  return {
    loading, now, bodyOn, missing, missingProfile,
    /** Days with a weight, oldest first: the steps of "how you changed". */
    weighDays: [...new Set((weight.data ?? []).map((w) => w.measured_on))].sort(),
    weights: (weight.data ?? []).map((w) => ({ date: w.measured_on, kg: Number(w.value) })),
    experience: (me?.profile.training_experience || 'intermediate') as 'beginner' | 'intermediate' | 'advanced',
  }
}

export const KIND_OF: Record<NeededMeasurement, MeasurementKind> = { weight: 'weight', waist: 'waist', hips: 'hips', neck: 'neck' }
