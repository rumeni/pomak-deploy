import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Card, FormError } from '../../components/ui'
import { api, errorMessage, scopeIsCurrent, type ScopedRequestConfig } from '../../lib/api'
import { formatDecimal, fromISODate } from '../../lib/format'
import { tokens } from '../../lib/tokens'
import { uuid } from '../../lib/uuid'
import { selectedWeeklyItem, type AthleteWeek, type WeeklyItem } from '../coach/weeklyNutrition'
import { useCoachWeek } from './coachWeek'
import { mealLabel } from './meals'
import { planDrafts } from './mealPlan'
import { rememberFood, saveDrafts } from './store'
import type { MealKey, MealSetting } from './types'
import { mondayOf } from './weeklyPlan'

function itemsFor(items: WeeklyItem[], weekday: number, meal: MealKey) {
  return items.filter(item => item.weekday === weekday && item.meal === meal)
}

/**
 * The coach's weekly nutrition plan for a date. `only`: just that meal (nothing when it has none).
 * `readOnly`: a day to look at; only what is eaten goes in the diary.
 */
export function WeeklyCoachNutrition({ ownerId, date, settings, only, readOnly = false }: {
  ownerId: string; date: string; settings: MealSetting[]; only?: MealKey; readOnly?: boolean
}) {
  const { t } = useTranslation()
  const week = mondayOf(date)
  const weekday = (fromISODate(date).getDay() + 6) % 7
  const scope = { ownerId, session: tokens.session() }
  const config: ScopedRequestConfig = { __pomakScope: scope }
  const path = `/coach/nutrition-weeks/${week}/`
  const query = useCoachWeek(ownerId, week, true)
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const [choices, setChoices] = useState<Record<string, string>>({})
  const data = query.isError ? null : query.data
  if (!data || !scopeIsCurrent(scope)) return null
  const today = data.items.filter(item => item.weekday === weekday && (!only || item.meal === only))
  if (only && !today.length) return null
  const choiceKey = (meal: MealKey, index: number) => JSON.stringify([data.connection_id, data.updated_at, meal, index])
  const selection = (items: WeeklyItem[], meal: MealKey) => items.map((item, index) => selectedWeeklyItem(item, choices[choiceKey(meal, index)]))
  const log = async (meal: MealKey) => {
    if (busy.current || !scopeIsCurrent(scope)) return
    busy.current = true; setPending(true); setError(null); setNotice(null)
    try {
      const fresh = (await api.get<AthleteWeek | null>(path, config)).data
      if (!fresh || fresh.connection_id !== data.connection_id || fresh.updated_at !== data.updated_at) {
        await query.refetch()
        setError(t('diary.weekPlanChanged'))
        return
      }
      const items = itemsFor(fresh.items, weekday, meal)
      const shown = itemsFor(data.items, weekday, meal)
      if (!items.length || JSON.stringify(items) !== JSON.stringify(shown)) {
        await query.refetch()
        setError(t('diary.weekPlanChanged'))
        return
      }
      const selected = selection(items, meal)
      if (selected.some(item => !item)) { setError(t('diary.weekPlanChanged')); return }
      const resolved = selected.filter((item): item is WeeklyItem => item !== null)
      const drafts = planDrafts(resolved, date, meal, new Date(), uuid)
      if (drafts.length !== items.length || !scopeIsCurrent(scope)) return
      await saveDrafts(ownerId, drafts)
      await Promise.allSettled(resolved.flatMap(item => item.food ? [rememberFood(ownerId, item.food)] : []))
      if (scopeIsCurrent(scope)) setNotice(t('diary.weekPlanLogged'))
    } catch (cause) { if (scopeIsCurrent(scope)) setError(errorMessage(cause)) }
    finally { busy.current = false; setPending(false) }
  }
  return <Card title={t('diary.coachWeeklyTitle', { name: data.coach_name })}>
    {!today.length && <p className="text-sm text-muted">{t('diary.weekPlanNone')}</p>}
    {settings.filter(m => today.some(item => item.meal === m.key)).map(m => {
      const items = itemsFor(today, weekday, m.key)
      return <section key={m.key} className="rounded-xl bg-surface p-3">
        {!only && <h3 className="font-semibold">{mealLabel(m.key, settings, t)}</h3>}
        {items.map((item, index) => {
          const key = choiceKey(m.key, index)
          const options = [{ food_id: item.food_id, food: item.food, grams: item.grams }, ...(item.alternatives ?? [])]
          const label = (option: typeof options[number]) => `${option.food?.name ?? t('coachSpace.weekNutrition.unavailable')} ${formatDecimal(Number(option.grams))} g${option.food ? ` · ${formatDecimal(Number(option.food.kcal) * Number(option.grams) / 100)} kcal` : ''}`
          return options.length > 1 ? <label key={key} className="mt-2 block text-sm">
            {t('diary.chooseAlternative', { name: item.food?.name ?? t('coachSpace.weekNutrition.unavailable') })}
            <select disabled={pending} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2"
              value={choices[key] ?? item.food_id} onChange={e => { setChoices(old => ({ ...old, [key]: e.target.value })); setNotice(null); setError(null) }}>
              {options.map(option => <option key={option.food_id} value={option.food_id} disabled={!option.food}>{label(option)}</option>)}
            </select>
          </label> : <p key={key} className="text-sm">{label(options[0])}</p>
        })}
        {!readOnly && <button type="button" disabled={pending || selection(items, m.key).some(item => !item)} onClick={() => void log(m.key)}
          className="mt-2 min-h-11 w-full rounded-xl bg-brand-soft font-semibold text-brand-dark disabled:opacity-50">{t('diary.logFromPlan')}</button>}
      </section>
    })}
    <FormError message={error} />
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </Card>
}
