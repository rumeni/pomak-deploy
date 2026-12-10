import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'

import { Card, FormError } from '../../components/ui'
import { api, errorMessage, scopeIsCurrent, type ScopedRequestConfig } from '../../lib/api'
import { addDays, formatLongDate, fromISODate } from '../../lib/format'
import { tokens } from '../../lib/tokens'
import { uuid } from '../../lib/uuid'
import type { Food } from '../nutrition/api'
import type { SavedMeal } from './api'
import { mealLabel } from './meals'
import { entryFromSavedItem } from './model'
import { rememberFood, saveDrafts } from './store'
import type { MealKey, MealSetting } from './types'
import { mondayOf, plannedMealFor, weekDates, type PlannedMeal } from './weeklyPlan'

export function WeeklyMealPlan({ ownerId, date, settings }: { ownerId: string; date: string; settings: MealSetting[] }) {
  const { t, i18n } = useTranslation()
  const client = useQueryClient()
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState(date)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const busy = useRef(false)
  const monday = mondayOf(selected)
  const scope = { ownerId, session: tokens.session() }
  const config: ScopedRequestConfig = { __pomakScope: scope }
  const key = ['personal-meal-plan', ownerId, scope.session.id, monday]
  const week = useQuery({
    queryKey: key,
    queryFn: async () => (await api.get<PlannedMeal[]>(`/nutrition/meal-plan/weeks/${monday}/`, config)).data,
    enabled: open,
    retry: false,
  })
  const meals = useQuery({
    queryKey: ['personal-plan-saved-meals', ownerId, scope.session.id, i18n.language],
    queryFn: async () => (await api.get<SavedMeal[]>('/nutrition/saved-meals/', config)).data,
    enabled: open,
    retry: false,
    staleTime: 0,
  })
  const slots = week.data ?? []
  const savedMeals = meals.data ?? []
  const move = (day: string) => { setSelected(day); setNotice(null); setError(null) }

  const act = async (work: () => Promise<void>) => {
    if (busy.current || !scopeIsCurrent(scope)) return
    busy.current = true
    setPending(true)
    setError(null)
    setNotice(null)
    try { await work() }
    catch (cause) { if (scopeIsCurrent(scope)) setError(errorMessage(cause)) }
    finally { busy.current = false; setPending(false) }
  }

  const change = (meal: MealKey, id: string) => void act(async () => {
    const url = `/nutrition/meal-plan/slots/${selected}/${meal}/`
    if (id) await api.put(url, { saved_meal_id: id }, config)
    else await api.delete(url, config)
    if (!scopeIsCurrent(scope)) return
    await client.invalidateQueries({ queryKey: key, exact: true })
    setNotice(t('diary.weekPlanSaved'))
  })

  const log = (meal: MealKey, expectedId: string) => void act(async () => {
    // Re-read the selected slot and saved meal before writing. Never silently
    // log an old plan or a partially unavailable saved meal.
    const current = (await api.get<PlannedMeal[]>(`/nutrition/meal-plan/weeks/${monday}/`, config)).data
    if (plannedMealFor(current, selected, meal)?.saved_meal_id !== expectedId) {
      await client.invalidateQueries({ queryKey: key, exact: true })
      setError(t('diary.weekPlanChanged'))
      return
    }
    const saved = (await api.get<SavedMeal[]>('/nutrition/saved-meals/', config)).data.find(m => m.id === expectedId)
    if (!saved?.items.length) { setError(t('diary.weekPlanChanged')); return }
    const items = await Promise.all(saved.items.map(async item => {
      if (!item.food) return item
      const food = (await api.get<Food>(`/nutrition/foods/${item.food.id}/`, config)).data
      return { ...item, food }
    }))
    const now = new Date()
    const drafts = items.map(item => entryFromSavedItem(item, uuid(), selected, meal, now))
    if (drafts.some(draft => draft === null)) { setError(t('diary.weekPlanChanged')); return }
    if (!scopeIsCurrent(scope)) return
    await saveDrafts(ownerId, drafts.flatMap(draft => draft ? [draft] : []))
    // A failed optional cache write cannot turn a durable log into a retry.
    await Promise.allSettled(items.flatMap(item => item.food ? [rememberFood(ownerId, item.food)] : []))
    if (scopeIsCurrent(scope)) setNotice(t('diary.weekPlanLogged'))
  })

  return (
    <Card>
      <button type="button" disabled={pending} aria-expanded={open} className="flex min-h-11 w-full items-center justify-between font-semibold" onClick={() => setOpen(v => !v)}>
        {t('diary.weekPlanTitle')} <span aria-hidden>{open ? '⌃' : '⌄'}</span>
      </button>
      {open && <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3">
        <p className="text-sm text-muted">{t('diary.weekPlanHint')}</p>
        <div className="flex items-center justify-between gap-2">
          <button type="button" className="min-h-11 px-2" aria-label={t('diary.weekPlanPrev')} onClick={() => move(addDays(selected, -7))}>←</button>
          <span className="text-center text-sm font-semibold">{formatLongDate(fromISODate(monday))} – {formatLongDate(fromISODate(addDays(monday, 6)))}</span>
          <button type="button" className="min-h-11 px-2" aria-label={t('diary.weekPlanNext')} onClick={() => move(addDays(selected, 7))}>→</button>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {weekDates(monday).map(day => <button key={day} type="button" aria-pressed={selected === day}
            aria-label={formatLongDate(fromISODate(day))} onClick={() => move(day)}
            className={`flex min-h-12 flex-col items-center justify-center rounded-lg text-xs ${selected === day ? 'bg-brand-soft font-semibold text-brand-dark' : 'bg-surface'}`}>
            <span>{new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(fromISODate(day))}</span>
            <span>{fromISODate(day).getDate()}{slots.some(slot => slot.date === day) ? ' •' : ''}</span>
          </button>)}
        </div>
        <h3 className="font-semibold">{formatLongDate(fromISODate(selected))}</h3>
        {(week.isLoading || meals.isLoading) && <p className="text-sm text-muted">{t('common.loading')}</p>}
        {(week.isError || meals.isError) && <FormError message={t('errors.loadFailed')} />}
        {week.isSuccess && meals.isSuccess && <>
          {!savedMeals.length && <p className="text-sm text-muted">{t('diary.weekPlanEmpty')}</p>}
          {settings.filter(m => m.enabled || !!plannedMealFor(slots, selected, m.key)).map(m => {
            const slot = plannedMealFor(slots, selected, m.key)
            return <section key={m.key} className="flex flex-col gap-2 rounded-xl bg-surface p-3">
              <label className="flex flex-col gap-1 text-sm font-medium">
                {mealLabel(m.key, settings, t)}
                <select value={slot?.saved_meal_id ?? ''} onChange={e => change(m.key, e.target.value)} className="min-h-11 w-full rounded-lg border border-line bg-card px-2">
                  <option value="">{t('diary.weekPlanNone')}</option>
                  {slot && !savedMeals.some(item => item.id === slot.saved_meal_id) && <option value={slot.saved_meal_id} disabled>{t('diary.weekPlanChanged')}</option>}
                  {savedMeals.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
              {slot && savedMeals.some(item => item.id === slot.saved_meal_id) && <button type="button" onClick={() => log(m.key, slot.saved_meal_id)}
                className="min-h-11 rounded-lg bg-brand-soft px-3 text-sm font-semibold text-brand-dark">{t('diary.logFromPlan')}</button>}
            </section>
          })}
        </>}
        <FormError message={error} />
        {notice && <p role="status" className="text-sm font-medium text-brand-dark">{notice}</p>}
      </fieldset>}
    </Card>
  )
}
