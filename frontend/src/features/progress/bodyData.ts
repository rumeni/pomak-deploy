import { useAuth } from '../../lib/auth'
import { toISODate } from '../../lib/format'
import { useMeasurements, type Measurement, type MeasurementKind } from './api'
import { ageOn, navyNeeds, type BodyInput, type Sex } from './bodyModel'

export type NeededMeasurement = 'weight' | 'waist' | 'hips' | 'neck'

/** The latest value on or before a day (lists are newest first); `exact` only that day's. */
function valueOn(rows: Measurement[] | undefined, day: string, exact = false): number | null {
  const row = rows?.find((r) => (exact ? r.measured_on === day : r.measured_on <= day))
  return row ? Number(row.value) : null
}

/**
 * The person's body measurements, loaded only when `enabled` (after the person opted in).
 * - `bodyOn(day)`: the body as known on that day (circumferences carried forward);
 * - `bodyMeasuredOn(day)`: only what was measured that very day (for history, so an old day never
 *   borrows a later or earlier tape measurement as if it were its own);
 * - `missing`: what today's outline still needs, from values valid today (a future-dated entry
 *   does not count);
 * - `error`: a failed request, so the screen offers a retry instead of asking again for data the
 *   person already has.
 */
export function useBodyData(enabled: boolean) {
  const { me } = useAuth()
  const queries = {
    weight: useMeasurements('weight', enabled),
    waist: useMeasurements('waist', enabled),
    hips: useMeasurements('hips', enabled),
    chest: useMeasurements('chest', enabled),
    neck: useMeasurements('neck', enabled),
  }
  const all = Object.values(queries)
  const loading = all.some((q) => q.isLoading)
  const error = all.find((q) => q.isError)?.error ?? null
  const retry = () => all.forEach((q) => { if (q.isError) void q.refetch() })
  const sex = (me?.profile.sex || '') as Sex | ''
  const heightCm = me?.profile.height_cm ? Number(me.profile.height_cm) : null
  const ageYears = ageOn(me?.profile.birth_date)
  const today = toISODate(new Date())

  const build = (day: string, exact: boolean): BodyInput | null => {
    const weightKg = valueOn(queries.weight.data, day, exact)
    if (!sex || !heightCm || !weightKg) return null
    return {
      sex, heightCm, weightKg, ageYears,
      waistCm: valueOn(queries.waist.data, day, exact), hipsCm: valueOn(queries.hips.data, day, exact),
      chestCm: valueOn(queries.chest.data, day, exact), neckCm: valueOn(queries.neck.data, day, exact),
    }
  }
  const bodyOn = (day: string) => build(day, false)
  const bodyMeasuredOn = (day: string) => build(day, true)

  const now = bodyOn(today)
  const missingProfile = [!sex && 'sex', !heightCm && 'height'].filter(Boolean) as ('sex' | 'height')[]
  const missing: NeededMeasurement[] = []
  if (valueOn(queries.weight.data, today) === null) missing.push('weight')
  for (const need of sex ? navyNeeds(sex) : (['waistCm', 'neckCm'] as const)) {
    const kind = need.replace('Cm', '') as 'waist' | 'hips' | 'neck'
    if (valueOn(queries[kind].data, today) === null) missing.push(kind)
  }
  // One weight per day (the newest entry), up to today.
  const weights: { date: string; kg: number }[] = []
  for (const w of queries.weight.data ?? []) {
    if (w.measured_on <= today && !weights.some((x) => x.date === w.measured_on)) weights.push({ date: w.measured_on, kg: Number(w.value) })
  }
  return {
    loading, error, retry, today, now, bodyOn, bodyMeasuredOn, missing, missingProfile,
    /** Days with a weight, oldest first: the steps of "how you changed". */
    weighDays: weights.map((w) => w.date).sort(),
    weights,
    experience: (me?.profile.training_experience || 'intermediate') as 'beginner' | 'intermediate' | 'advanced',
  }
}

export const KIND_OF: Record<NeededMeasurement, MeasurementKind> = { weight: 'weight', waist: 'waist', hips: 'hips', neck: 'neck' }
