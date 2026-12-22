import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import i18n from '../../i18n'
import { api, errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useAskBeforeBack, useBackTo, useCloseOnBack } from '../../lib/backNavigation'
import { formatDecimal, parseDecimal } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { useWeekPlan } from '../diary/api'
import { useCoachPlan } from '../diary/coachPlan'
import { usePlaceName } from '../diary/usePlaceName'
import { itemsTotals, planItems, tableRows } from '../diary/weeklyPlan'
import { MealCell, WeekTable } from '../diary/WeekTable'
import type { Food } from '../nutrition/api'
import { ChooseMatch } from './ChooseMatch'
import { allLines, type Block } from './document'
import { ImportSource, type PlanPicture } from './ImportSource'
import { loadMemory, nameKey, saveMemory, type Memory } from './memory'
import { isTotal, nutritionLines, readNutrition, type ReadDay } from './parseNutrition'
import { trainingLines } from './parseTraining'
import { ImportSummary, MatchRow } from './parts'
import { PictureCheck } from './PictureCheck'
import { findFoods, gramsOfOne, toOwnPlan, toPlanItems, toWeek, type FoundFood, type PlannedMeal } from './resolveNutrition'
import { catalog } from './words'

function readPlan(blocks: Block[]): { days: ReadDay[] | null; problem: 'nothing' | 'training' | null } {
  const lines = allLines(blocks)
  if (trainingLines(lines) > nutritionLines(lines)) return { days: null, problem: 'training' }
  const days = readNutrition(blocks)
  const real = days.some((d) => d.meals.some((m) => m.foods.some((f) => f.grams !== null || f.count !== null)))
  return real ? { days, problem: null } : { days: null, problem: 'nothing' }
}

/** A nutrition plan from a file, checked by the person and handed over as a week of meals. */
export function ImportNutrition({ onBack, onDone, doneLabel, saving = false, error = null, initial, wrongKind, ownPage = false }: {
  onBack: () => void
  onDone: (week: PlannedMeal[]) => void
  doneLabel: string
  saving?: boolean
  error?: string | null
  initial?: Block[]
  /** What to offer when the file is a training plan. */
  wrongKind?: (blocks: Block[]) => ReactNode
  /** It has an address of its own, which the browser's back button leaves. */
  ownPage?: boolean
}) {
  const { t } = useTranslation()
  const [read, setRead] = useState(() => (initial ? readPlan(initial) : { days: null, problem: null }))
  const [source, setSource] = useState<Block[]>(initial ?? [])
  const [picture, setPicture] = useState<PlanPicture>()
  const foods = useQuery({
    queryKey: ['foods', i18n.language, 'all'], staleTime: 5 * 60_000,
    queryFn: async () => (await api.get<Food[]>('/nutrition/foods/', { params: { all: 1 } })).data,
  })
  const back = read.days ? () => setRead({ days: null, problem: null }) : onBack
  useCloseOnBack(back)
  // Inside the coach's editor that screen asks by itself.
  useAskBeforeBack(ownPage && !!read.days, t('common.leaveUnsaved'))
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('importPlan.nutrition.title')} onBack={back} />
      {!read.days ? (
        <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
          <ImportSource kind="nutrition" problem={read.problem && t(`importPlan.nutrition.${read.problem}`)} onRead={(blocks, from) => { setSource(blocks); setPicture(from); setRead(readPlan(blocks)) }} />
          {read.problem === 'training' && wrongKind?.(source)}
        </div>
      ) : foods.isError ? <p className="p-6 text-center text-danger">{t('errors.loadFailed')}</p>
        : !foods.data ? <LoadingScreen /> : <>{picture && <div className="mx-auto max-w-xl px-4 pt-4"><PictureCheck picture={picture} ignore={isTotal} /></div>}<Review days={read.days} foods={foods.data} doneLabel={doneLabel} saving={saving} error={error} onDone={onDone} /></>}
    </div>
  )
}

function Review({ days, foods, doneLabel, saving, error, onDone }: { days: ReadDay[]; foods: Food[]; doneLabel: string; saving: boolean; error: string | null; onDone: (week: PlannedMeal[]) => void }) {
  const { t } = useTranslation()
  const ownerId = useAuth().me?.id ?? ''
  const placeName = usePlaceName()
  const list = useMemo(() => catalog(foods), [foods])
  const byId = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods])
  const [memory] = useState(() => loadMemory(ownerId, 'nutrition'))
  const found = useMemo(() => findFoods(days, list, byId, memory), [days, list, byId, memory])
  const [picked, setPicked] = useState<Record<string, Food | null>>({})
  /** Grams of one piece as typed, by food and unit. */
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [open, setOpen] = useState<string | null>(null)

  const entry = new Map(found.map((f) => [f.key, f]))
  const chosen = (key: string) => (key in picked ? picked[key] : entry.get(key)?.best ?? null)
  const pieceKey = (f: FoundFood, food: Food) => `${food.id}|${f.unit}`
  const eachOf = (f: FoundFood, food: Food): number | null => {
    const text = typed[pieceKey(f, food)]
    const value = text === undefined ? gramsOfOne(food, f.unit, memory) : parseDecimal(text)
    return value !== null && value >= 0.1 && value <= 5000 ? value : null
  }
  const missingGrams = (f: FoundFood) => { const food = chosen(f.key); return f.counted && !!food && eachOf(f, food) === null }
  const confirmed = (f: FoundFood) => (f.key in picked || f.level === 'sure') && !missingGrams(f)
  // Decided once: a row does not jump away while it is being answered.
  const [asked] = useState(() => new Set(found.filter((f) => f.level !== 'sure' || (f.counted && !!f.best && gramsOfOne(f.best, f.unit, memory) === null)).map((f) => f.key)))
  const week = toWeek(days, (key) => {
    const f = entry.get(key), food = chosen(key)
    return f && food ? { food, each: f.counted ? eachOf(f, food) : null } : null
  }, (n) => t('nutritionHub.mealNumber', { number: n }))
  const items = toPlanItems(week)
  const notes = items.filter((i) => !i.food).length

  const row = (f: FoundFood) => {
    const food = chosen(f.key)
    const each = food && eachOf(f, food)
    return (
      <MatchRow key={f.key} written={f.raw} detail={f.times > 1 ? `×${f.times}` : undefined} chosen={food?.name ?? null} confirmed={confirmed(f)} leftText={t('importPlan.nutrition.asNote')} onChange={() => setOpen(f.key)}
        onConfirm={f.key in picked || f.level === 'sure' ? undefined : () => setPicked((old) => ({ ...old, [f.key]: food }))}>
        {f.counted && food && (
          <label className="mt-1 flex items-center gap-2 pl-9 text-sm">
            <span>{f.unit ? t(`importPlan.units.${f.unit as 'komad'}`, { defaultValue: f.unit }) : t('importPlan.nutrition.onePiece')} =</span>
            <input value={typed[pieceKey(f, food)] ?? (each ? formatDecimal(each) : '')} inputMode="decimal" aria-label={t('importPlan.nutrition.gramsOfOne', { name: food.name })}
              onChange={(e) => setTyped((old) => ({ ...old, [pieceKey(f, food)]: e.target.value }))}
              className={`min-h-11 w-20 rounded-xl border bg-surface px-2 text-right tabular-nums outline-none focus:border-brand ${each ? 'border-line' : 'border-accent'}`} />
            <span className="text-muted">g</span>
            {!each && <span className="font-semibold text-accent">{t('importPlan.nutrition.enterGrams')}</span>}
          </label>
        )}
      </MatchRow>
    )
  }
  const submit = () => {
    const learned: Memory = { names: {}, grams: {} }
    for (const [key, food] of Object.entries(picked)) if (food) learned.names[nameKey(entry.get(key)!.name)] = food.id
    for (const [key, text] of Object.entries(typed)) { const value = parseDecimal(text); if (value) learned.grams[key] = value }
    saveMemory(ownerId, 'nutrition', learned)
    onDone(week)
  }
  const check = found.filter((f) => asked.has(f.key))
  const sure = found.filter((f) => !asked.has(f.key))
  const opened = open === null ? undefined : entry.get(open)
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-4 py-4">
      <div className="mx-auto flex w-full max-w-xl flex-col gap-4 px-4">
        <ImportSummary sure={found.filter(confirmed).length} total={found.length} text={t('importPlan.nutrition.checkText')} />
        {check.length > 0 && <Card title={t('importPlan.check')}><ul className="-mx-4">{check.map(row)}</ul></Card>}
        {sure.length > 0 && (
          <details className="rounded-2xl bg-card ring-1 ring-line" open={!check.length}>
            <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold">{t('importPlan.sureList', { count: sure.length })}</summary>
            <ul className="border-t border-line">{sure.map(row)}</ul>
          </details>
        )}
        {days.length === 1 && days[0].weekday === null && <p className="text-sm text-muted">{t('importPlan.nutrition.everyDay')}</p>}
        <h2 className="text-lg font-bold">{t('importPlan.nutrition.preview')}</h2>
      </div>
      <WeekTable today={null} rows={tableRows(items)} totals={(weekday) => itemsTotals(planItems(items, weekday))}
        cell={(weekday, meal) => { const here = planItems(items, weekday, meal); return <MealCell name={here[0]?.meal_name} items={here} place={placeName(weekday, meal)} /> }} />
      <div className="mx-auto flex w-full max-w-xl flex-col gap-2 px-4">
        {notes > 0 && <p className="text-sm text-muted">{t('importPlan.nutrition.notes', { count: notes })}</p>}
        <FormError message={error} />
        <Button disabled={!week.length || saving} onClick={submit}>{saving ? t('common.saving') : doneLabel}</Button>
      </div>
      {opened && (
        <ChooseMatch written={opened.raw} options={opened.options} chosen={chosen(opened.key)} list={list} leaveLabel={t('importPlan.nutrition.keepNote')} detail={(f) => `${formatDecimal(Number(f.kcal))} ${t('nutrition.kcal')} · ${t('nutrition.per100')}`}
          onPick={(food) => { setPicked((old) => ({ ...old, [opened.key]: food })); setOpen(null) }} onClose={() => setOpen(null)} />
      )}
    </div>
  )
}

/** One's own weekly plan from a file. */
export function ImportNutritionPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const initial = (useLocation().state as { blocks?: Block[] } | null)?.blocks
  const back = useBackTo('/ishrana')
  const coach = useCoachPlan()
  const plan = useWeekPlan()
  const [ids] = useState(() => new Map<string, string>())
  const save = useMutation({
    networkMode: 'always',
    mutationFn: async (week: PlannedMeal[]) => {
      const draft = toOwnPlan(week, uuid, (weekday) => t(`mySchedule.dayAria.${weekday}`))
      // The same plan keeps the IDs of its meals, so a second try after a lost answer does not save them twice.
      const signature = JSON.stringify(draft.meals.map(({ name, items }) => [name, items]))
      const idOf = new Map(draft.meals.map((m, i) => {
        const key = `${i}|${signature}`
        if (!ids.has(key)) ids.set(key, m.id)
        return [m.id, ids.get(key)!]
      }))
      await api.post('/nutrition/meal-plan/import/', {
        meals: draft.meals.map((m) => ({ ...m, id: idOf.get(m.id) })), slots: draft.slots.map((s) => ({ ...s, saved_meal_id: idOf.get(s.saved_meal_id) })),
      })
      await Promise.all([qc.invalidateQueries({ queryKey: ['week-plan'] }), qc.invalidateQueries({ queryKey: ['saved-meals'] })])
    },
    onSuccess: () => navigate('/ishrana/plan', { replace: true }),
  })
  // While a coach guides nutrition the plan is the coach's.
  if (coach.data?.allowed) return <Navigate to="/ishrana/plan" replace />
  return (
    <ImportNutrition
      ownPage initial={initial} onBack={back} doneLabel={t('importPlan.nutrition.save')} saving={save.isPending} error={save.isError ? errorMessage(save.error) : null}
      onDone={(week) => { if (!plan.data?.length || window.confirm(t('importPlan.nutrition.replaceConfirm'))) save.mutate(week) }}
      wrongKind={(blocks) => <Link to="/trening/unos" state={{ blocks }} replace className="app-button flex min-h-12 items-center justify-center bg-brand font-semibold text-white">{t('importPlan.toTraining')}</Link>}
    />
  )
}
