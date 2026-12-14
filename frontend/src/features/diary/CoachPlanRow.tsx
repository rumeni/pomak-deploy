import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatDecimal } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { isNetworkFailure } from '../coach/access'
import { selectedWeeklyItem, type WeeklyItem } from '../coach/weeklyNutrition'
import { useCoachPlan } from './coachPlan'
import { entryFromSavedItem } from './model'
import { rememberFood, saveDrafts } from './store'
import type { DiaryEntry, MealKey } from './types'
import { itemsTotals, weekdayOfDate } from './weeklyPlan'

/** What the coach's plan has for this meal, written in the diary with one tap (without internet too). */
export function CoachPlanRow({ ownerId, date, meal, entries, onNotice }: { ownerId: string; date: string; meal: MealKey; entries: DiaryEntry[]; onNotice: (message: string) => void }) {
  const { t } = useTranslation()
  const { data, fresh } = useCoachPlan()
  const adding = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const plan = data?.plan
  const here = (items: WeeklyItem[]) => items.filter((item) => item.weekday === weekdayOfDate(date) && item.meal === meal)
  const items = here(plan?.items ?? [])
  if (!plan || !items.length) return null

  // A choice belongs to one version of the plan.
  const key = (index: number) => `${plan.revision}:${index}`
  const chosen = items.map((item, i) => selectedWeeklyItem(item, choices[key(i)]))
  const ready = chosen.every((item) => item !== null)
  const written = (item: WeeklyItem) => {
    const foods = [item.food, ...(item.alternatives ?? []).map((o) => o.food)].flatMap((food) => food?.id ?? [])
    return entries.some((e) => (foods.length ? !!e.food_id && foods.includes(e.food_id) : e.name === item.name))
  }
  // Already written down for this meal: do not invite writing it twice.
  if (items.every(written)) {
    return <p className="rounded-2xl bg-brand-soft px-4 py-3 text-sm font-medium text-brand-dark">✓ {t('nutritionHub.planLogged', { name: items[0].meal_name || t('diary.coachPlan', { name: data.coach_name }) })}</p>
  }

  const add = async () => {
    // A second tap must not log the meal twice.
    if (adding.current || !ready) return
    adding.current = true
    setPending(true)
    setError(null)
    try {
      let current = items
      try { current = here((await fresh()).plan?.items ?? []) } catch (cause) { if (!isNetworkFailure(cause)) throw cause }
      if (JSON.stringify(current) !== JSON.stringify(items)) {
        setError(t('diary.weekPlanChanged'))
        return
      }
      const now = new Date()
      await saveDrafts(ownerId, chosen.flatMap((item) => entryFromSavedItem(item, uuid(), date, meal, now) ?? []))
      await Promise.allSettled(chosen.flatMap((item) => (item.food ? [rememberFood(ownerId, item.food)] : [])))
      onNotice(t('feedback.mealAdded'))
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      adding.current = false
      setPending(false)
    }
  }

  const label = (item: Pick<WeeklyItem, 'food' | 'grams'> & { name?: string; portion_name?: string }) =>
    [item.food?.name ?? (item.name || t('coachSpace.weekNutrition.unavailable')), item.portion_name || (item.grams && `${formatDecimal(Number(item.grams))} g`)].filter(Boolean).join(' ')
  return (
    <section className="rounded-2xl bg-card p-4 ring-1 ring-accent/50">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('diary.coachPlan', { name: data.coach_name })}</p>
      <p className="mt-1 font-semibold">{items[0].meal_name} <span className="font-normal text-muted tabular-nums">{items[0].meal_name && '· '}{itemsTotals(chosen.filter((item) => item !== null)).kcal} {t('nutrition.kcal')}</span></p>
      {items.map((item, i) => (item.alternatives?.length ? (
        <label key={i} className="mt-2 block text-sm">
          {t('diary.chooseAlternative', { name: item.food?.name ?? t('coachSpace.weekNutrition.unavailable') })}
          <select disabled={pending} value={choices[key(i)] ?? item.food_id ?? ''} onChange={(e) => { setChoices((old) => ({ ...old, [key(i)]: e.target.value })); setError(null) }}
            className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2">
            {[{ ...item, food_id: item.food_id ?? '' }, ...item.alternatives].map((o) => <option key={o.food_id} value={o.food_id} disabled={!o.food}>{label(o)}</option>)}
          </select>
        </label>
      ) : <p key={i} className="text-sm text-muted">{label(item)}</p>))}
      <FormError message={error} />
      <Button variant="secondary" className="mt-2 w-full" disabled={pending || !ready} onClick={() => void add()}>{t('diary.logFromPlan')}</Button>
    </section>
  )
}
