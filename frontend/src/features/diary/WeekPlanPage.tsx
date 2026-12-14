import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useBackTo } from '../../lib/backNavigation'
import { addDays, formatDecimal, toISODate } from '../../lib/format'
import { WEEKDAYS, type Weekday } from '../coach/plansApi'
import { MacroLine } from '../nutrition/MacroLine'
import { WorkoutOptions } from '../training/WorkoutOptions'
import { useEditPlan, useSavedMeals, useWeekPlan, type SavedMeal } from './api'
import { useCoachWeek } from './coachWeek'
import type { DayTotals } from './model'
import { PlanTabs } from './PlanTabs'
import { MEALS, type MealKey } from './types'
import { coachDay, dayTotals, mealTotals, MIN_PLAN_ROWS, mondayOf, planRows, plannedMeal, savePlanRows, weekdayOfDate } from './weeklyPlan'

const HERE = '/ishrana/plan'

interface Place { weekday: Weekday; meal: MealKey }
interface Done { text: string; undo?: Place & { savedMealId: string } }

/**
 * The week as one table: a column for each day, a row for each meal (three at least) and the day's
 * total, worked out by itself, at the bottom. It repeats every week and writes nothing in the diary.
 */
export function WeekPlanPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const today = toISODate(new Date())
  const back = useBackTo('/ishrana')
  const plan = useWeekPlan()
  const meals = useSavedMeals()
  const edit = useEditPlan()
  const coach = useCoachWeek(me?.id, mondayOf(today), !!me && !me.profile.is_coach)
  const nextCoach = useCoachWeek(me?.id, addDays(mondayOf(today), 7), !!me && !me.profile.is_coach)
  const [source, setSource] = useState<'mine' | 'coach' | 'coachNext'>('mine')
  const [extended, setExtended] = useState<number | null>(null)
  const [choosing, setChoosing] = useState<Place | null>(null)
  const [opened, setOpened] = useState<(Place & { saved: SavedMeal }) | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const forget = useCallback(() => setDone(null), [setDone])

  // Back from making a new meal for a field of the table (?dan=&obrok=): it goes there, once.
  const incoming = (location.state as { createdMealId?: string } | null)?.createdMealId
  const day = params.get('dan')
  const slotMeal = params.get('obrok') as MealKey
  const placed = useRef<string | null>(null)
  const { mutate } = edit
  useEffect(() => {
    if (!incoming || placed.current === incoming) return
    placed.current = incoming
    if (day !== null && /^[0-6]$/.test(day) && MEALS.includes(slotMeal)) mutate({ weekday: Number(day) as Weekday, meal: slotMeal, savedMealId: incoming })
    // Forget it, so that opening this address again does not put it back over a later change.
    navigate(HERE, { replace: true, state: null })
  }, [incoming, day, slotMeal, mutate, navigate])

  if (!me) return <LoadingScreen />
  const failed = (plan.isError && !plan.data) || (meals.isError && !meals.data)
  const rows = planRows(me.id, plan.data, extended)
  const place = (p: Place) => `${t(`mySchedule.dayAria.${p.weekday}`)} · ${t('nutritionHub.mealNumber', { number: MEALS.indexOf(p.meal) + 1 })}`
  const error = edit.isError ? errorMessage(edit.error) : null
  const resize = (count: number) => { savePlanRows(me.id, count); setExtended(count) }

  const removeRow = async () => {
    const meal = MEALS[rows - 1]
    const used = plan.data!.filter((s) => s.meal === meal)
    if (used.length && !window.confirm(t('nutritionHub.removeRowConfirm', { count: used.length }))) return
    try {
      for (const slot of used) await edit.mutateAsync({ weekday: slot.weekday, meal, savedMealId: null })
      resize(rows - 1)
    } catch { /* shown below the table */ }
  }

  const coachWeek = source === 'coach' ? coach.data : nextCoach.data
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('diary.weekPlanTitle')} onBack={back} />
      <div className="mx-auto flex max-w-7xl flex-col gap-3 py-4">
        {(coach.data || nextCoach.data) && (
          <div className="px-4">
            <PlanTabs label={t('diary.weekPlanTitle')} value={source} onChange={setSource} options={[
              { value: 'mine', label: t('diary.groceryPersonal') },
              ...(coach.data ? [{ value: 'coach' as const, label: t('diary.groceryCoach') }] : []),
              ...(nextCoach.data ? [{ value: 'coachNext' as const, label: t('nutritionHub.coachNext') }] : []),
            ]} />
          </div>
        )}
        {source !== 'mine' ? (coachWeek && (
          <WeekTable today={source === 'coach' ? weekdayOfDate(today) : null} totals={(weekday) => coachDay(coachWeek.items, weekday).totals}
            rows={MEALS.filter((meal) => coachWeek.items.some((item) => item.meal === meal)).map((meal) => ({
              key: meal, cell: (weekday) => <Foods items={coachDay(coachWeek.items, weekday, meal).foods} />,
            }))} />
        )) : failed ? (
          <div className="flex flex-col items-center gap-2 p-4 text-center">
            <p className="text-danger">{t('errors.loadFailed')}</p>
            <Button variant="secondary" size="sm" onClick={() => { void plan.refetch(); void meals.refetch() }}>{t('common.retry')}</Button>
          </div>
        ) : !plan.data || !meals.data ? <p className="py-4 text-center text-muted">{t('common.loading')}</p> : (
          <>
            <WeekTable today={weekdayOfDate(today)} totals={(weekday) => dayTotals(plan.data, meals.data, weekday)}
              rows={MEALS.slice(0, rows).map((meal) => ({
                key: meal,
                cell: (weekday) => {
                  const saved = plannedMeal(plan.data, meals.data, weekday, meal)
                  if (!saved) {
                    return (
                      <button type="button" aria-label={`${t('nutritionHub.addMeal')}: ${place({ weekday, meal })}`} onClick={() => { edit.reset(); setChoosing({ weekday, meal }) }}
                        className="flex min-h-24 w-full flex-1 items-center justify-center rounded-lg p-2 text-sm font-semibold text-brand-dark active:bg-brand-soft">+ {t('nutritionHub.addMeal')}</button>
                    )
                  }
                  return (
                    <button type="button" aria-label={`${saved.name}: ${place({ weekday, meal })}`} onClick={() => { edit.reset(); setOpened({ weekday, meal, saved }) }}
                      className="flex min-h-24 w-full flex-1 flex-col items-center gap-0.5 rounded-lg p-2 text-center active:bg-brand-soft">
                      <span className="font-semibold leading-tight [overflow-wrap:anywhere]">{saved.name}</span>
                      <Foods items={saved.items.map((item) => ({ name: item.food?.name ?? item.name, amount: item.portion_name || (item.grams ? `${formatDecimal(Number(item.grams))}\u00a0g` : '') }))} />
                    </button>
                  )
                },
              }))} />
            <div className="mx-auto flex w-full max-w-xl flex-col gap-2 px-4">
              <FormError message={choosing || opened ? null : error} />
              {rows < MEALS.length && <Button variant="secondary" onClick={() => resize(rows + 1)}>+ {t('nutritionHub.extendPlan')}</Button>}
              {rows > MIN_PLAN_ROWS && <Button variant="ghost" className="text-danger" disabled={edit.isPending} onClick={() => void removeRow()}>{t('nutritionHub.removeRow')}</Button>}
              <p className="text-center text-sm text-muted">{t('nutritionHub.planHint')}</p>
            </div>
          </>
        )}
      </div>

      {choosing && (
        <ChooseMeal
          title={place(choosing)} meals={meals.data ?? []} current={plannedMeal(plan.data, meals.data, choosing.weekday, choosing.meal)?.id}
          from={`${HERE}?dan=${choosing.weekday}&obrok=${choosing.meal}`} busy={edit.isPending} error={error}
          onClose={() => setChoosing(null)} onPick={(id) => edit.mutate({ ...choosing, savedMealId: id }, { onSuccess: () => setChoosing(null) })}
        />
      )}
      {opened && (
        <WorkoutOptions
          title={opened.saved.name} kicker={place(opened)} editTo={`/ishrana/obroci/${opened.saved.id}`} editLabel={t('nutritionHub.editMeal')} editNote={t('nutritionHub.editEverywhere')}
          from={HERE} removeLabel={t('nutritionHub.removeFromDay')} busy={edit.isPending} error={error}
          also={{ label: t('nutritionHub.replaceMeal'), onClick: () => { setChoosing({ weekday: opened.weekday, meal: opened.meal }); setOpened(null) } }}
          onClose={() => setOpened(null)}
          onRemove={() => edit.mutate({ weekday: opened.weekday, meal: opened.meal, savedMealId: null }, {
            onSuccess: () => { setDone({ text: t('nutritionHub.removed', { name: opened.saved.name }), undo: { weekday: opened.weekday, meal: opened.meal, savedMealId: opened.saved.id } }); setOpened(null) },
          })}
        />
      )}
      {done && (
        <ActionFeedback floating kind="info" message={done.text} onDismiss={forget}
          action={done.undo && { label: t('workoutOptions.undo'), disabled: edit.isPending, onClick: () => edit.mutate(done.undo!, { onSuccess: forget }) }} />
      )}
    </div>
  )
}

/** Seven columns; on a phone the table is wider than the screen and opens at today. */
function WeekTable({ today, rows, totals }: {
  today: Weekday | null
  rows: { key: string; cell: (weekday: Weekday) => React.ReactNode }[]
  totals: (weekday: Weekday) => DayTotals
}) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const column = box.current?.querySelector<HTMLElement>('[data-today]')
    if (box.current && column) box.current.scrollLeft = column.offsetLeft - 16
  }, [])
  const line = 'border border-line'
  return (
    <div ref={box} tabIndex={0} role="region" aria-label={t('diary.weekPlanTitle')} data-tab-swipe-ignore className="relative overflow-x-auto px-4 pb-2">
      <table className="w-full min-w-[68rem] table-fixed border-collapse bg-card">
        <thead>
          <tr>
            {WEEKDAYS.map((weekday) => (
              <th key={weekday} scope="col" data-today={weekday === today || undefined} className={`${line} px-1 py-3 text-sm font-bold uppercase ${weekday === today ? 'bg-accent text-black' : 'bg-brand-soft text-ink'}`}>
                {t(`mySchedule.dayAria.${weekday}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="h-px">
              {WEEKDAYS.map((weekday) => <td key={weekday} className={`${line} h-full p-1 align-top`}><div className="flex h-full flex-col">{row.cell(weekday)}</div></td>)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            {WEEKDAYS.map((weekday) => {
              const tot = totals(weekday)
              return (
                <td key={weekday} className={`${line} bg-brand-soft px-1 py-3 text-center align-top text-sm font-bold tabular-nums`}>
                  <span className="block uppercase">{t('nutritionHub.total')}:</span>
                  <span className="block">{formatDecimal(tot.kcal)} {t('nutrition.kcal')}</span>
                  {([['proteinShort', tot.protein], ['carbsShort', tot.carbs], ['fatShort', tot.fat]] as const).map(([name, macro]) => (
                    <span key={name} className="block">{t(`nutrition.${name}`)} = {formatDecimal(macro.value)} g{macro.unknown > 0 && '*'}</span>
                  ))}
                  {[tot.protein, tot.carbs, tot.fat].some((m) => m.unknown > 0) && <span className="block text-xs font-normal text-muted">* {t('nutritionHub.unknownMacro')}</span>}
                </td>
              )
            })}
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

function Foods({ items }: { items: { name: string; amount: string }[] }) {
  return <>{items.map((item, i) => <span key={i} className="block text-center text-sm leading-snug text-muted [overflow-wrap:anywhere]">{item.name}{item.amount && ` ${item.amount}`}</span>)}</>
}

/** One's own meals to choose from, and making a new one on the spot, which comes back to this field. */
function ChooseMeal({ title, meals, current, from, busy, error, onPick, onClose }: {
  title: string; meals: SavedMeal[]; current?: string; from: string; busy: boolean; error: string | null; onPick: (id: string) => void; onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <BottomSheet label={t('nutritionHub.addMeal')} kicker={title} title={t('nutritionHub.addMeal')} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-2 pb-2">
        <FormError message={error} />
        {meals.length === 0 && <p className="text-sm text-muted">{t('nutritionHub.noMealsYet')}</p>}
        {meals.map((meal) => {
          const tot = mealTotals(meal)
          return (
            <button key={meal.id} type="button" disabled={busy} aria-pressed={meal.id === current} onClick={() => onPick(meal.id)}
              className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl bg-card px-3 py-2 text-left active:bg-brand-soft disabled:opacity-50 ${meal.id === current ? 'ring-2 ring-accent' : 'ring-1 ring-line'}`}>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{meal.name}</span>
                <span className="block text-xs text-muted"><MacroLine protein={tot.protein.value} carbs={tot.carbs.value} fat={tot.fat.value} /></span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{tot.kcal} {t('nutrition.kcal')}</span>
            </button>
          )
        })}
        <Link to="/ishrana/obroci/novi" state={{ from }} className="app-button mt-2 flex min-h-12 items-center justify-center bg-brand font-semibold text-white">+ {t('nutritionHub.newMeal')}</Link>
      </div>
    </BottomSheet>
  )
}
