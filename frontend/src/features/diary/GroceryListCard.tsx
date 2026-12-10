import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Card, FormError } from '../../components/ui'
import { api, scopeIsCurrent, type ScopedRequestConfig } from '../../lib/api'
import { addDays, formatDecimal, formatLongDate, fromISODate } from '../../lib/format'
import { tokens } from '../../lib/tokens'
import type { AthleteWeek } from '../coach/weeklyNutrition'
import type { SavedMeal } from './api'
import { coachGroceries, groceryCheckKey, groceryChoiceScope, personalGroceries } from './groceryList'
import { mealLabel, mealSettings } from './meals'
import { mondayOf, type PlannedMeal } from './weeklyPlan'

export function GroceryListCard({ ownerId, date, isCoach }: { ownerId: string; date: string; isCoach: boolean }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [visited, setVisited] = useState(false)
  const scope = { ownerId, session: tokens.session() }
  return <Card>
    <button type="button" aria-expanded={open} onClick={() => { setVisited(true); setOpen(v => !v) }} className="flex min-h-11 w-full items-center justify-between font-semibold">
      {t('diary.groceryTitle')} <span aria-hidden>{open ? '⌃' : '⌄'}</span>
    </button>
    {visited && scopeIsCurrent(scope) && <div hidden={!open}><GroceryWeek key={JSON.stringify([ownerId, scope.session.id])} ownerId={ownerId} date={date} isCoach={isCoach} open={open} /></div>}
  </Card>
}

function GroceryWeek({ ownerId, date, isCoach, open }: { ownerId: string; date: string; isCoach: boolean; open: boolean }) {
  const { t, i18n } = useTranslation()
  const [week, setWeek] = useState(() => mondayOf(date))
  const [source, setSource] = useState<'personal' | 'coach'>('personal')
  const [checks, setChecks] = useState<Record<string, boolean>>({})
  const [choices, setChoices] = useState<Record<string, string>>({})
  const [showOptions, setShowOptions] = useState(false)
  const scope = { ownerId, session: tokens.session() }
  const config: ScopedRequestConfig = { __pomakScope: scope }
  const slots = useQuery({
    queryKey: ['personal-meal-plan', ownerId, scope.session.id, week],
    queryFn: async () => (await api.get<PlannedMeal[]>(`/nutrition/meal-plan/weeks/${week}/`, config)).data,
    enabled: open && source === 'personal', retry: false, refetchOnMount: 'always',
  })
  const meals = useQuery({
    queryKey: ['personal-plan-saved-meals', ownerId, scope.session.id, i18n.language],
    queryFn: async () => (await api.get<SavedMeal[]>('/nutrition/saved-meals/', config)).data,
    enabled: open && source === 'personal', retry: false, refetchOnMount: 'always',
  })
  const coach = useQuery({
    queryKey: ['my-weekly-nutrition', ownerId, scope.session.id, week, i18n.language],
    queryFn: async () => (await api.get<AthleteWeek | null>(`/coach/nutrition-weeks/${week}/`, config)).data,
    enabled: open && !isCoach && source === 'coach', retry: false, refetchOnMount: 'always', refetchInterval: open ? 30_000 : false,
  })
  if (!scopeIsCurrent(scope)) return null
  const isPersonal = source === 'personal'
  const ready = isPersonal ? slots.isSuccess && meals.isSuccess && !slots.isFetching && !meals.isFetching
    : coach.isSuccess && !coach.isFetching
  const failed = isPersonal ? slots.isError || meals.isError : coach.isError
  const assigned = !isPersonal && ready ? coach.data : null
  const choiceScope = assigned ? groceryChoiceScope(assigned) : ''
  const listScope = JSON.stringify([source, week, choiceScope])
  const currentChoices = Object.fromEntries((assigned?.items ?? []).flatMap((_, i) => {
    const id = choices[JSON.stringify([listScope, i])]
    return id ? [[String(i), id]] : []
  }))
  const list = ready ? isPersonal ? personalGroceries(slots.data ?? [], meals.data ?? [])
    : coachGroceries(assigned?.items ?? [], currentChoices) : null
  const rows = list?.rows.slice().sort((a, b) => a.name.localeCompare(b.name, i18n.language) || a.id.localeCompare(b.id)) ?? []
  const checkKey = (row: typeof rows[number]) => JSON.stringify([listScope, groceryCheckKey(row)])
  const count = rows.filter(row => checks[checkKey(row)]).length
  const move = (days: number) => setWeek(value => addDays(value, days))
  const refresh = () => { if (isPersonal) { void slots.refetch(); void meals.refetch() } else void coach.refetch() }
  return <div className="flex flex-col gap-3">
    <p className="text-sm text-muted">{t('diary.groceryHint')}</p>
    {!isCoach && <div className="grid grid-cols-2 gap-2">
      {(['personal', 'coach'] as const).map(value => <button type="button" key={value} aria-pressed={source === value}
        onClick={() => { setSource(value); setShowOptions(false) }} className={`min-h-11 rounded-lg px-2 text-sm font-semibold ${source === value ? 'bg-brand-soft text-brand-dark' : 'bg-surface'}`}>
        {t(value === 'personal' ? 'diary.groceryPersonal' : 'diary.groceryCoach')}
      </button>)}
    </div>}
    <div className="flex items-center justify-between gap-2">
      <button type="button" aria-label={t('diary.weekPlanPrev')} className="min-h-11 px-2" onClick={() => move(-7)}>←</button>
      <span className="text-center text-sm font-semibold">{formatLongDate(fromISODate(week))} – {formatLongDate(fromISODate(addDays(week, 6)))}</span>
      <button type="button" aria-label={t('diary.weekPlanNext')} className="min-h-11 px-2" onClick={() => move(7)}>→</button>
    </div>
    {failed ? <><FormError message={t('errors.loadFailed')} /><button type="button" className="min-h-11 font-semibold text-brand-dark" onClick={refresh}>{t('diary.groceryRefresh')}</button></> : !ready && <p className="text-sm text-muted">{t('common.loading')}</p>}
    {ready && assigned && assigned.items.some(item => item.alternatives?.length) && <>
      <button type="button" aria-expanded={showOptions} className="min-h-11 text-left font-semibold text-brand-dark" onClick={() => setShowOptions(v => !v)}>{t('diary.groceryOptions')}</button>
      {showOptions && <>
        <p className="text-xs text-muted">{t('diary.groceryOptionHint')}</p>
        {assigned.items.map((item, i) => {
          if (!item.alternatives?.length) return null
          const key = JSON.stringify([listScope, i])
          const options = [{ food_id: item.food_id, food: item.food, grams: item.grams }, ...item.alternatives]
          return <label key={key} className="text-sm">
            {formatLongDate(fromISODate(addDays(week, item.weekday)))} · {mealLabel(item.meal, mealSettings(null), t)} · {item.food?.name ?? t('coachSpace.weekNutrition.unavailable')}
            <select value={choices[key] ?? item.food_id} onChange={e => setChoices(old => ({ ...old, [key]: e.target.value }))}
              className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2">
              {options.map(option => <option key={option.food_id} value={option.food_id} disabled={!option.food}>
                {option.food?.name ?? t('coachSpace.weekNutrition.unavailable')} · {formatDecimal(Number(option.grams))} g
              </option>)}
            </select>
          </label>
        })}
      </>}
    </>}
    {list && <>
      {!!list.omitted && <p role="status" className="rounded-lg bg-surface p-2 text-sm">{t('diary.groceryOmitted', { count: list.omitted })}</p>}
      {!rows.length ? <p className="text-sm text-muted">{t('diary.groceryEmpty')}</p> : <>
        <div className="flex items-center justify-between gap-2 text-sm">
          <span role="status">{t('diary.groceryProgress', { count, total: rows.length })}</span>
          <button type="button" className="min-h-11 text-brand-dark" onClick={() => setChecks(old => {
            const next = { ...old }
            for (const row of rows) delete next[checkKey(row)]
            return next
          })}>{t('diary.groceryReset')}</button>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-label={t('diary.groceryTitle')} aria-valuemin={0} aria-valuemax={rows.length} aria-valuenow={count}>
          <div className="h-full bg-brand" style={{ width: `${100 * count / rows.length}%` }} />
        </div>
        {rows.map(row => <label key={row.id} className="flex min-h-12 items-center gap-3 rounded-lg bg-surface p-2">
          <input type="checkbox" checked={!!checks[checkKey(row)]} onChange={e => {
            const checked = e.target.checked
            setChecks(old => ({ ...old, [checkKey(row)]: checked }))
          }} className="size-5 accent-current" />
          <span className={`min-w-0 flex-1 ${checks[checkKey(row)] ? 'line-through text-muted' : ''}`}>
            {row.name}{row.recipe && <span className="block text-xs text-muted">{t('diary.groceryRecipe')}</span>}
            {row.state !== 'na' && <span className="block text-xs text-muted">{t(`nutrition.state_${row.state}`)}</span>}
          </span>
          <span className="shrink-0 font-semibold tabular-nums">{row.grams >= 1000 && Math.round(row.grams * 10) % 100 === 0 ? `${formatDecimal(row.grams / 1000)} kg` : `${formatDecimal(row.grams)} g`}</span>
        </label>)}
        <p className="text-xs text-muted">{t('diary.groceryWeightHint')}</p>
      </>}
    </>}
  </div>
}
