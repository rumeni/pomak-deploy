import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Card, FormError } from '../../components/ui'
import { api, errorMessage, scopeIsCurrent, type ScopedRequestConfig } from '../../lib/api'
import { formatDecimal, fromISODate } from '../../lib/format'
import { tokens } from '../../lib/tokens'
import { uuid } from '../../lib/uuid'
import type { AthleteWeek, WeeklyItem } from '../coach/weeklyNutrition'
import { mealLabel } from './meals'
import { planDrafts } from './mealPlan'
import { rememberFood, saveDrafts } from './store'
import type { MealKey, MealSetting } from './types'
import { mondayOf } from './weeklyPlan'

function itemsFor(items: WeeklyItem[], weekday: number, meal: MealKey) {
  return items.filter(item => item.weekday === weekday && item.meal === meal)
}

export function WeeklyCoachNutrition({ ownerId, date, settings }: { ownerId: string; date: string; settings: MealSetting[] }) {
  const { t, i18n } = useTranslation()
  const week = mondayOf(date)
  const weekday = (fromISODate(date).getDay() + 6) % 7
  const scope = { ownerId, session: tokens.session() }
  const config: ScopedRequestConfig = { __pomakScope: scope }
  const path = `/coach/nutrition-weeks/${week}/`
  const query = useQuery({
    queryKey: ['my-weekly-nutrition', ownerId, scope.session.id, week, i18n.language],
    queryFn: async () => (await api.get<AthleteWeek | null>(path, config)).data,
    retry: false, refetchInterval: 30_000, staleTime: 0,
  })
  const [pending, setPending] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const busy = useRef(false)
  const data = query.isError ? null : query.data
  if (!data || !scopeIsCurrent(scope)) return null
  const today = data.items.filter(item => item.weekday === weekday)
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
      if (!items.length || items.some(item => !item.food) || JSON.stringify(items) !== JSON.stringify(shown)) {
        await query.refetch()
        setError(t('diary.weekPlanChanged'))
        return
      }
      const drafts = planDrafts(items, date, meal, new Date(), uuid)
      if (drafts.length !== items.length || !scopeIsCurrent(scope)) return
      await saveDrafts(ownerId, drafts)
      await Promise.allSettled(items.flatMap(item => item.food ? [rememberFood(ownerId, item.food)] : []))
      if (scopeIsCurrent(scope)) setNotice(t('diary.weekPlanLogged'))
    } catch (cause) { if (scopeIsCurrent(scope)) setError(errorMessage(cause)) }
    finally { busy.current = false; setPending(false) }
  }
  return <Card title={t('diary.coachWeeklyTitle', { name: data.coach_name })}>
    {!today.length && <p className="text-sm text-muted">{t('diary.weekPlanNone')}</p>}
    {settings.filter(m => today.some(item => item.meal === m.key)).map(m => {
      const items = itemsFor(today, weekday, m.key)
      return <section key={m.key} className="rounded-xl bg-surface p-3">
        <h3 className="font-semibold">{mealLabel(m.key, settings, t)}</h3>
        <p className="text-sm">{items.map(item => `${item.food?.name ?? t('coachSpace.weekNutrition.unavailable')} ${formatDecimal(Number(item.grams))} g`).join(' · ')}</p>
        <button type="button" disabled={pending || items.some(item => !item.food)} onClick={() => void log(m.key)}
          className="mt-2 min-h-11 w-full rounded-xl bg-brand-soft font-semibold text-brand-dark disabled:opacity-50">{t('diary.logFromPlan')}</button>
      </section>
    })}
    <FormError message={error} />
    {notice && <p role="status" className="text-sm">{notice}</p>}
  </Card>
}
