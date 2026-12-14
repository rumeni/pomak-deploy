import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card, EmptyState, ScreenHeader } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { useBackTo } from '../../lib/backNavigation'
import { formatDecimal, toISODate } from '../../lib/format'
import { useSavedMeals, useWeekPlan } from './api'
import { useCoachWeek } from './coachWeek'
import { alphabetical, coachGroceries, groceryAmount, groceryChoiceScope, isBought, loadBought, personalGroceries, saveBought, type Bought, type GroceryRow } from './groceryList'
import { mealLabel, mealSettings } from './meals'
import { PlanTabs } from './PlanTabs'
import { mondayOf } from './weeklyPlan'

/** What the weekly plan needs: each food once, with its amounts from the whole week added up. */
export function GroceryPage() {
  const { t, i18n } = useTranslation()
  const { me } = useAuth()
  const back = useBackTo('/ishrana')
  const today = toISODate(new Date())
  const monday = mondayOf(today)
  const plan = useWeekPlan()
  const meals = useSavedMeals()
  const coach = useCoachWeek(me?.id, monday, !!me && !me.profile.is_coach)
  const [source, setSource] = useState<'mine' | 'coach'>('mine')

  const mine = source === 'mine'
  const failed = mine ? (plan.isError && !plan.data) || (meals.isError && !meals.data) : coach.isError
  const ready = mine ? !!plan.data && !!meals.data : !!coach.data
  const coachItems = coach.data?.items ?? []
  const scope = coach.data ? groceryChoiceScope(coach.data) : ''
  const [choices, setChoices] = useState<Record<string, string>>({})
  const list = mine
    ? personalGroceries(plan.data ?? [], meals.data ?? [])
    : coachGroceries(coachItems, Object.fromEntries(coachItems.flatMap((_, i) => { const id = choices[`${scope}:${i}`]; return id ? [[String(i), id]] : [] })))

  // Ticks stay on this device for the week and for this list; next Monday the list starts again.
  const prefix = `pomak.grocery.${me?.id}.`
  const storageKey = `${prefix}${monday}.${source}`
  const [ticks, setTicks] = useState<Record<string, Bought>>({})
  const bought = ticks[storageKey] ?? loadBought(storageKey)
  const update = (next: Bought) => { setTicks((old) => ({ ...old, [storageKey]: next })); saveBought(storageKey, prefix, monday, next) }
  const toggle = (row: GroceryRow) => {
    const next = { ...bought }
    if (isBought(bought, row)) delete next[row.id]
    else next[row.id] = row.grams
    update(next)
  }
  const count = list.rows.filter((row) => isBought(bought, row)).length
  const rows = alphabetical(list.rows, i18n.language)
  const options = coachItems.flatMap((item, index) => (item.alternatives?.length ? [{ item, index }] : []))

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('diary.groceryTitle')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        {!!coach.data && (
          <PlanTabs label={t('diary.weekPlanTitle')} value={source} onChange={setSource}
            options={[{ value: 'mine', label: t('diary.groceryPersonal') }, { value: 'coach', label: t('diary.groceryCoach') }]} />
        )}
        {failed ? (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <p className="text-danger">{t('errors.loadFailed')}</p>
            <Button variant="secondary" size="sm" onClick={() => { void plan.refetch(); void meals.refetch(); void coach.refetch() }}>{t('common.retry')}</Button>
          </div>
        ) : !ready ? <p className="py-4 text-center text-muted">{t('common.loading')}</p> : (
          <>
            {options.length > 0 && (
              <Card className="!p-4">
                <p className="font-semibold">{t('diary.groceryOptions')}</p>
                <p className="text-xs text-muted">{t('diary.groceryOptionHint')}</p>
                {options.map(({ item, index }) => {
                  const key = `${scope}:${index}`
                  return (
                    <label key={key} className="mt-2 block text-sm">
                      {t(`mySchedule.dayAria.${item.weekday}`)} · {mealLabel(item.meal, mealSettings(me?.profile.meals), t)}
                      <select value={choices[key] ?? item.food_id} onChange={(e) => setChoices((old) => ({ ...old, [key]: e.target.value }))} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2">
                        {[{ food_id: item.food_id, food: item.food, grams: item.grams }, ...item.alternatives!].map((o) => (
                          <option key={o.food_id} value={o.food_id} disabled={!o.food}>{o.food?.name ?? t('coachSpace.weekNutrition.unavailable')} · {formatDecimal(Number(o.grams))} g</option>
                        ))}
                      </select>
                    </label>
                  )
                })}
              </Card>
            )}
            {!!list.omitted && <p role="status" className="rounded-xl bg-accent/15 px-3 py-2 text-sm">{t('diary.groceryOmitted', { count: list.omitted })}</p>}
            {!list.rows.length ? (
              <EmptyState title={t('nutritionHub.groceriesEmpty')} text={t('nutritionHub.groceriesEmptyText')}
                action={mine ? <Link to="/ishrana/plan" className="inline-flex min-h-12 items-center rounded-xl bg-brand px-5 font-semibold text-white">{t('diary.weekPlanTitle')}</Link> : undefined} />
            ) : (
              <>
                <div>
                  <div className="flex items-center justify-between gap-2 text-sm">
                    <span role="status" className="font-semibold tabular-nums">{t('nutritionHub.boughtCount', { count, total: list.rows.length })}</span>
                    <button type="button" disabled={!count} className="min-h-11 rounded-xl px-2 font-semibold text-brand-dark active:bg-brand-soft disabled:opacity-40" onClick={() => update({})}>{t('diary.groceryReset')}</button>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-card ring-1 ring-line" role="progressbar" aria-label={t('diary.groceryTitle')} aria-valuemin={0} aria-valuemax={list.rows.length} aria-valuenow={count}>
                    <div className="h-full bg-brand" style={{ width: `${(100 * count) / list.rows.length}%` }} />
                  </div>
                </div>
                <ul className="rounded-2xl bg-card shadow-sm ring-1 ring-line/60">
                  {rows.map((row) => {
                    const done = isBought(bought, row)
                    return (
                      <li key={row.id} className="border-b border-line last:border-0">
                        <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2">
                          <input type="checkbox" checked={done} onChange={() => toggle(row)} className="size-5 shrink-0 accent-brand" />
                          <span className={`min-w-0 flex-1 ${done ? 'text-muted line-through' : 'font-medium'}`}>
                            {row.name}
                            {row.recipe && <span className="block text-xs font-normal text-muted">{t('diary.groceryRecipe')}</span>}
                          </span>
                          <span className={`shrink-0 tabular-nums ${done ? 'text-muted' : 'font-semibold'}`}>{groceryAmount(row.grams, formatDecimal)}</span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
                <p className="text-xs text-muted">{t('nutritionHub.groceriesNote')}</p>
              </>
            )}
          </>
        )}
      </div>
    </div>
  )
}
