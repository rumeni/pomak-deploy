import { useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Button, Card, FormError } from '../../components/ui'
import { api, errorMessage, scopeIsCurrent, type ScopedRequestConfig } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { addDays, formatLongDate, fromISODate, toISODate } from '../../lib/format'
import { tokens } from '../../lib/tokens'
import { uuid } from '../../lib/uuid'
import { isNetworkFailure } from './access'
import { mealLabel, mealSettings } from '../diary/meals'
import { MEALS, type MealKey } from '../diary/types'
import { mondayOf, weekDates } from '../diary/weeklyPlan'
import { FoodSearch } from './MealPlanPanel'
import { newPlanItem } from './mealPlanDraft'
import { useClientGuard } from './guard'
import { templateAttempt, weeklyDraft, weeklyInput, type TemplateAttempt, type CoachWeek, type NutritionTemplate, type WeeklyDraft } from './weeklyNutrition'

export function WeeklyNutritionPanel({ clientId }: { clientId: string }) {
  const { me } = useAuth()
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return <Card>
    <button type="button" aria-expanded={open} className="min-h-11 w-full text-left font-semibold" onClick={() => setOpen(v => !v)}>{t('coachSpace.weekNutrition.title')} {open ? '⌃' : '⌄'}</button>
    {open && me && <WeeklyNutritionWeeks key={me.id + ':' + clientId} ownerId={me.id} clientId={clientId} />}
  </Card>
}

function WeeklyNutritionWeeks({ ownerId, clientId }: { ownerId: string; clientId: string }) {
  const { t, i18n } = useTranslation()
  const [week, setWeek] = useState(() => mondayOf(toISODate(new Date())))
  const scope = { ownerId, session: tokens.session() }
  const config: ScopedRequestConfig = { __pomakScope: scope }
  const key = ['coach-client-nutrition-week', clientId, ownerId, scope.session.id, week, i18n.language]
  const path = `/coach/clients/${clientId}/nutrition-weeks/${week}/`
  const plan = useQuery({ queryKey: key, queryFn: async () => (await api.get<CoachWeek>(path, config)).data, retry: false, refetchInterval: 30_000 })
  const guard = useClientGuard(clientId, plan, { key, redact: d => ({ ...d, items: [], allowed: false }) })
  const data = guard.state === 'ok' && (!plan.isError || isNetworkFailure(plan.error)) ? plan.data : undefined
  const navigateWeek = (offset: number) => setWeek(v => addDays(v, offset))
  return <div className="flex flex-col gap-3">
    <div className="flex items-center justify-between gap-2">
      <button type="button" className="min-h-11 px-2" aria-label={t('diary.weekPlanPrev')} onClick={() => navigateWeek(-7)}>←</button>
      <span className="text-sm font-semibold">{formatLongDate(fromISODate(week))}</span>
      <button type="button" className="min-h-11 px-2" aria-label={t('diary.weekPlanNext')} onClick={() => navigateWeek(7)}>→</button>
    </div>
    {plan.isLoading && <p>{t('common.loading')}</p>}
    {plan.isError && <FormError message={t('errors.loadFailed')} />}
    {data && !data.allowed && <p>{t('coachSpace.mealPlan.notAllowed')}</p>}
    {data?.allowed && <WeekEditor key={data.access.connection_id + ':' + week} data={data} offline={plan.isError} week={week} path={path} queryKey={key} config={config} />}
  </div>
}

function WeekEditor({ data, offline, week, path, queryKey, config }: { data: CoachWeek; offline: boolean; week: string; path: string; queryKey: readonly unknown[]; config: ScopedRequestConfig }) {
  const { t, i18n } = useTranslation()
  const qc = useQueryClient()
  const scope = config.__pomakScope!
  const [items, setItems] = useState(() => weeklyDraft(data.items, t('coachSpace.weekNutrition.unavailable')))
  const [baseRevision, setBaseRevision] = useState(data.revision)
  const [publication, setPublication] = useState<{ id: string; signature: string } | null>(null)
  const creation = useRef<TemplateAttempt | null>(null)
  const [weekday, setWeekday] = useState(0)
  const [adding, setAdding] = useState<MealKey | null>(null)
  const [addingAlternative, setAddingAlternative] = useState<number | null>(null)
  const [templateId, setTemplateId] = useState('')
  const [name, setName] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const busy = useRef(false)
  const key = ['coach-nutrition-templates', scope.ownerId, scope.session.id, i18n.language]
  const templates = useQuery({ queryKey: key, queryFn: async () => (await api.get<NutritionTemplate[]>('/coach/nutrition-templates/', config)).data, retry: false })
  const labels = mealSettings(null)
  const run = async (action: () => Promise<void>) => {
    if (busy.current || offline || !scopeIsCurrent(scope)) return
    busy.current = true; setPending(true); setError(null); setNotice(null)
    try { await action() } catch (cause) { if (scopeIsCurrent(scope)) setError(errorMessage(cause)) }
    finally { busy.current = false; setPending(false) }
  }
  const stale = data.revision !== baseRevision
  const retryMatches = publication?.id === data.revision
    && publication?.signature === JSON.stringify(weeklyInput(items))
  const publish = () => void run(async () => {
    const input = weeklyInput(items)
    const signature = JSON.stringify(input)
    if (stale && !retryMatches) return
    const attempt = publication?.signature === signature ? publication : { id: uuid(), signature }
    setPublication(attempt)
    const res = await api.put<CoachWeek>(path, {
      connection_id: data.access.connection_id, items: input, expected_revision: baseRevision,
      request_id: attempt.id,
    }, config)
    if (!scopeIsCurrent(scope)) return
    setBaseRevision(res.data.revision)
    setPublication(null)
    qc.setQueryData(queryKey, res.data)
    setNotice(t('coachSpace.weekNutrition.published'))
  })
  const saveTemplate = (replace: boolean) => void run(async () => {
    const body = { name: name.trim(), items: weeklyInput(items) }
    if (!replace) creation.current = templateAttempt(creation.current, body, uuid)
    const res = replace && templateId
      ? await api.put<NutritionTemplate>(`/coach/nutrition-templates/${templateId}/`, body, config)
      : await api.post<NutritionTemplate>('/coach/nutrition-templates/', { ...body, id: creation.current!.id }, config)
    if (!scopeIsCurrent(scope)) return
    if (!replace) creation.current = null
    setTemplateId(res.data.id); setNotice(t('coachSpace.weekNutrition.templateSaved'))
    await qc.invalidateQueries({ queryKey: key })
  })
  const removeTemplate = () => void run(async () => {
    await api.delete(`/coach/nutrition-templates/${templateId}/`, config)
    if (!scopeIsCurrent(scope)) return
    setTemplateId(''); setName(''); await qc.invalidateQueries({ queryKey: key })
  })
  const change = (next: WeeklyDraft[]) => { setItems(next); setNotice(null) }
  const changeOptions = (index: number, alternatives: WeeklyDraft['alternatives']) => change(items.map((item, i) => i === index ? { ...item, alternatives } : item))
  return <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3">
    <p className="text-sm text-muted">{t('coachSpace.weekNutrition.hint')}</p>
    <label className="text-sm font-medium">{t('coachSpace.weekNutrition.template')}
      <select className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2" value={templateId} onChange={e => {
        const selected = (templates.data ?? []).find(x => x.id === e.target.value)
        setTemplateId(e.target.value); setName(selected?.name ?? '')
      }}>
        <option value="">—</option>
        {(templates.data ?? []).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
      </select>
    </label>
    {templates.isError && <FormError message={t('errors.loadFailed')} />}
    {templateId && <Button variant="secondary" onClick={() => {
      const selected = (templates.data ?? []).find(x => x.id === templateId)
      if (selected && window.confirm(t('coachSpace.weekNutrition.loadConfirm'))) { setAddingAlternative(null); setAdding(null); change(weeklyDraft(selected.items, t('coachSpace.weekNutrition.unavailable'))) }
    }}>{t('coachSpace.weekNutrition.load')}</Button>}
    <div className="grid grid-cols-7 gap-1">
      {weekDates(week).map((date, i) => <button type="button" key={date} aria-pressed={weekday === i} onClick={() => { setWeekday(i); setAdding(null); setAddingAlternative(null) }}
        className={`flex min-h-12 flex-col items-center justify-center rounded-lg text-xs ${weekday === i ? 'bg-brand-soft font-semibold text-brand-dark' : 'bg-surface'}`}>
        <span>{new Intl.DateTimeFormat(i18n.language, { weekday: 'short' }).format(fromISODate(date))}</span><span>{fromISODate(date).getDate()}{items.some(x => x.weekday === i) ? ' •' : ''}</span>
      </button>)}
    </div>
    <button type="button" className="min-h-11 text-sm font-semibold text-brand-dark" disabled={weekday === 0} onClick={() => {
      if (items.some(x => x.weekday === weekday) && !window.confirm(t('coachSpace.weekNutrition.loadConfirm'))) return
      setAddingAlternative(null)
      change([...items.filter(x => x.weekday !== weekday), ...items.filter(x => x.weekday === weekday - 1).map(x => ({ ...x, weekday }))])
    }}>{t('coachSpace.weekNutrition.copyPrevious')}</button>
    {MEALS.map(meal => {
      const rows = items.map((item, index) => ({ item, index })).filter(x => x.item.weekday === weekday && x.item.meal === meal)
      return <section key={meal} className="rounded-xl bg-surface p-3">
        <h3 className="font-semibold">{mealLabel(meal, labels, t)}</h3>
        {rows.map(({ item, index }) => <div key={index} className="border-b border-line py-2 last:border-0">
          <div className="flex items-center gap-2">
          <span className="min-w-0 flex-1">{item.name}</span>
          <input aria-label={t('coachSpace.mealPlan.grams', { name: item.name })} inputMode="decimal" value={item.grams}
            onChange={e => change(items.map((x, i) => i === index ? { ...x, grams: e.target.value, portion_name: '' } : x))}
            className="min-h-11 w-20 rounded-lg border border-line bg-card px-2 text-right" /> g
          <button type="button" aria-label={t('coachSpace.mealPlan.remove', { name: item.name })} onClick={() => { setAddingAlternative(null); change(items.filter((_, i) => i !== index)) }} className="size-11">✕</button>
          </div>
          {(item.alternatives ?? []).map((option, oi) => <div key={option.food_id} className="ml-3 flex items-center gap-2 text-sm">
            <span className="min-w-0 flex-1">{t('coachSpace.weekNutrition.or')} {option.name}</span>
            <input aria-label={t('coachSpace.mealPlan.grams', { name: option.name })} inputMode="decimal" value={option.grams}
              onChange={e => changeOptions(index, item.alternatives?.map((x, j) => j === oi ? { ...x, grams: e.target.value } : x))}
              className="min-h-11 w-20 rounded-lg border border-line bg-card px-2 text-right" /> g
            <button type="button" aria-label={t('coachSpace.mealPlan.remove', { name: option.name })} className="size-11"
              onClick={() => changeOptions(index, item.alternatives?.filter((_, j) => j !== oi))}>✕</button>
          </div>)}
          {addingAlternative === index ? <FoodSearch onPick={food => {
            if (food.id === item.food_id || item.alternatives?.some(x => x.food_id === food.id)) {
              setError(t('coachSpace.weekNutrition.duplicateAlternative')); return
            }
            if ((item.alternatives?.length ?? 0) >= 3) return
            changeOptions(index, [...(item.alternatives ?? []), { food_id: food.id, name: food.name, grams: item.grams }])
            setAddingAlternative(null); setError(null)
          }} onCancel={() => setAddingAlternative(null)} /> : (item.alternatives?.length ?? 0) < 3 &&
            <button type="button" className="ml-3 min-h-11 text-sm text-brand-dark" onClick={() => { setAdding(null); setAddingAlternative(index) }}>
              {t('coachSpace.weekNutrition.addAlternative')}
            </button>}
        </div>)}
        {adding === meal ? <FoodSearch onPick={food => { change([...items, { ...newPlanItem(meal, food), weekday }]); setAdding(null) }} onCancel={() => setAdding(null)} />
          : <button type="button" className="min-h-11 font-semibold text-brand-dark" onClick={() => { setAddingAlternative(null); setAdding(meal) }}>{t('coachSpace.mealPlan.addFood')}</button>}
      </section>
    })}
    <label className="text-sm font-medium">{t('coachSpace.weekNutrition.templateName')}
      <input value={name} maxLength={100} onChange={e => setName(e.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-line bg-card px-2" />
    </label>
    <Button variant="secondary" disabled={offline || !name.trim()} onClick={() => saveTemplate(false)}>{t('coachSpace.weekNutrition.saveTemplate')}</Button>
    {templateId && <>
      <Button variant="secondary" disabled={offline || !name.trim()} onClick={() => { if (window.confirm(t('coachSpace.weekNutrition.replaceConfirm'))) saveTemplate(true) }}>{t('coachSpace.weekNutrition.replaceTemplate')}</Button>
      <Button variant="ghost" disabled={offline} onClick={() => { if (window.confirm(t('coachSpace.weekNutrition.deleteConfirm'))) removeTemplate() }}>{t('coachSpace.weekNutrition.deleteTemplate')}</Button>
    </>}
    {stale && !retryMatches && <div role="alert" className="text-sm">
      <p>{t('coachSpace.weekNutrition.staleDraft')}</p>
      <Button variant="secondary" disabled={offline} onClick={() => {
        if (!window.confirm(t('coachSpace.weekNutrition.loadConfirm'))) return
        setAddingAlternative(null); setAdding(null)
        setItems(weeklyDraft(data.items, t('coachSpace.weekNutrition.unavailable')))
        setBaseRevision(data.revision); setPublication(null); setError(null); setNotice(null)
      }}>{t('coachSpace.weekNutrition.reloadDraft')}</Button>
    </div>}
    <Button disabled={offline || (stale && !retryMatches)} onClick={publish}>{t('coachSpace.weekNutrition.publish')}</Button>
    {data.assigned && <p className="text-sm text-muted">{t('coachSpace.weekNutrition.published')}</p>}
    {notice && <p role="status">{notice}</p>}
    <FormError message={error} />
  </fieldset>
}
