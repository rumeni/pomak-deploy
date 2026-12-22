import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { Button, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useBackTo } from '../../lib/backNavigation'
import { toISODate } from '../../lib/format'
import type { Weekday } from '../coach/plansApi'
import { WorkoutOptions } from '../training/WorkoutOptions'
import { useEditPlan, useSavedMeals, useWeekPlan, type SavedMeal } from './api'
import { ChooseMeal } from './ChooseMeal'
import { useCoachPlan, usePlanSeen, type CoachPlan } from './coachPlan'
import { MEALS, type MealKey } from './types'
import { usePlaceName } from './usePlaceName'
import { dayTotals, itemsTotals, MIN_PLAN_ROWS, planItems, planRows, plannedMeal, savePlanRows, tableRows, weekdayOfDate } from './weeklyPlan'
import { MealCell, WeekTable } from './WeekTable'

const HERE = '/ishrana/plan'

interface Place { weekday: Weekday; meal: MealKey }
interface Done { text: string; undo: Place & { savedMealId: string } }

/**
 * The week as one table: a column for each day, a row for each meal (three at least) and the day's
 * total, worked out by itself, at the bottom. It repeats every week and writes nothing in the diary.
 * With a coach who guides nutrition it is the coach's plan, only to look at.
 */
export function WeekPlanPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const back = useBackTo('/ishrana')
  const coach = useCoachPlan()
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('diary.weekPlanTitle')} onBack={back} />
      <div className="mx-auto flex max-w-7xl flex-col gap-3 py-4">
        {!me || coach.isLoading ? <LoadingScreen />
          : coach.data?.plan ? <CoachTable coachName={coach.data.coach_name} plan={coach.data.plan} />
            : <OwnPlan ownerId={me.id} coach={coach.data?.connected ? coach.data : null} />}
      </div>
    </div>
  )
}

/** The plan the coach sent. Opening it is reading the message about it. */
function CoachTable({ coachName, plan }: { coachName: string | null; plan: NonNullable<CoachPlan['plan']> }) {
  const { t } = useTranslation()
  const placeName = usePlaceName()
  const { mutate: markSeen } = usePlanSeen()
  const unseen = plan.new ? plan.revision : null
  useEffect(() => { if (unseen) markSeen(unseen) }, [unseen, markSeen])
  return (
    <>
      <div className="mx-4 rounded-2xl bg-brand-soft px-4 py-3 text-sm">
        <p className="font-semibold">{t('diary.coachPlan', { name: coachName })}</p>
        <p>{t('nutritionHub.coachPlanReadOnly')} <Link to="/trener" className="font-semibold text-brand-dark underline">{t('nutritionHub.toCoach')}</Link></p>
      </div>
      <WeekTable today={weekdayOfDate(toISODate(new Date()))} rows={tableRows(plan.items)} totals={(weekday) => itemsTotals(planItems(plan.items, weekday))}
        cell={(weekday, meal) => { const items = planItems(plan.items, weekday, meal); return <MealCell name={items[0]?.meal_name} items={items} place={placeName(weekday, meal)} /> }} />
    </>
  )
}

/** One's own plan; while a coach guides nutrition but has not sent one yet, it cannot be changed either.
 * A coach without that permission changes nothing here. */
function OwnPlan({ ownerId, coach: connected }: { ownerId: string; coach: CoachPlan | null }) {
  const { t } = useTranslation()
  const coach = connected?.allowed ? connected : null
  const placeName = usePlaceName()
  const navigate = useNavigate()
  const location = useLocation()
  const [params] = useSearchParams()
  const plan = useWeekPlan()
  const meals = useSavedMeals()
  const edit = useEditPlan()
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
  // On a phone the plan shows one day; it stays in the address (?dan=) so that coming back from
  // making or editing a meal opens the same day, not today.
  const shownDay = day !== null && /^[0-6]$/.test(day) ? Number(day) as Weekday : null
  const showDay = (weekday: Weekday) => navigate(`${HERE}?dan=${weekday}`, { replace: true })
  useEffect(() => {
    if (!incoming || placed.current === incoming) return
    placed.current = incoming
    if (shownDay !== null && MEALS.includes(slotMeal)) mutate({ weekday: shownDay, meal: slotMeal, savedMealId: incoming })
    // Forget the meal and the field, so that opening this address again does not put it back over
    // a later change; the day stays, so the new meal is in sight.
    navigate(shownDay === null ? HERE : `${HERE}?dan=${shownDay}`, { replace: true, state: null })
  }, [incoming, shownDay, slotMeal, mutate, navigate])

  if ((plan.isError && !plan.data) || (meals.isError && !meals.data)) {
    return (
      <div className="flex flex-col items-center gap-2 p-4 text-center">
        <p className="text-danger">{t('errors.loadFailed')}</p>
        <Button variant="secondary" size="sm" onClick={() => { void plan.refetch(); void meals.refetch() }}>{t('common.retry')}</Button>
      </div>
    )
  }
  if (!plan.data || !meals.data) return <p className="py-4 text-center text-muted">{t('common.loading')}</p>

  const rows = planRows(ownerId, plan.data, extended)
  const place = (p: Place) => placeName(p.weekday, p.meal)
  const error = edit.isError ? errorMessage(edit.error) : null
  const resize = (count: number) => { savePlanRows(ownerId, count); setExtended(count) }
  const removeRow = async () => {
    const meal = rows[rows.length - 1]
    const used = plan.data.filter((s) => s.meal === meal)
    if (used.length && !window.confirm(t('nutritionHub.removeRowConfirm', { count: used.length }))) return
    try {
      for (const slot of used) await edit.mutateAsync({ weekday: slot.weekday, meal, savedMealId: null })
      resize(rows.length - 1)
    } catch { /* shown below the table */ }
  }

  return (
    <>
      {coach && (
        <div className="mx-4 rounded-2xl bg-brand-soft px-4 py-3 text-sm">
          <p className="font-semibold">{t('nutritionHub.coachDecides', { name: coach.coach_name })}</p>
          <p>{t('nutritionHub.coachNotSent')}</p>
        </div>
      )}
      {connected && !coach && (
        <p className="mx-4 text-sm text-muted">{t('nutritionHub.coachNotAllowed', { name: connected.coach_name })} <Link to="/trener?odeljak=sharing" className="font-semibold text-brand-dark underline">{t('nutritionHub.allowCoach')}</Link></p>
      )}
      <WeekTable today={weekdayOfDate(toISODate(new Date()))} rows={rows} totals={(weekday) => dayTotals(plan.data, meals.data, weekday)}
        day={shownDay} onDayChange={showDay}
        cell={(weekday, meal) => {
          const saved = plannedMeal(plan.data, meals.data, weekday, meal)
          return <MealCell name={saved?.name} items={saved?.items ?? []} place={placeName(weekday, meal)}
            onClick={coach ? undefined : () => { edit.reset(); if (saved) setOpened({ weekday, meal, saved }); else setChoosing({ weekday, meal }) }} />
        }} />
      {!coach && (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-2 px-4">
          <FormError message={choosing || opened ? null : error} />
          {rows.length < MEALS.length && <Button variant="secondary" onClick={() => resize(rows.length + 1)}>+ {t('nutritionHub.extendPlan')}</Button>}
          {rows.length > MIN_PLAN_ROWS && <Button variant="ghost" className="text-danger" disabled={edit.isPending} onClick={() => void removeRow()}>{t('nutritionHub.removeRow')}</Button>}
          <p className="text-center text-sm text-muted">{t('nutritionHub.planHint')}</p>
        </div>
      )}

      {choosing && (
        <ChooseMeal
          title={place(choosing)} meals={meals.data} current={plannedMeal(plan.data, meals.data, choosing.weekday, choosing.meal)?.id} busy={edit.isPending} error={error}
          onNew={() => navigate('/ishrana/obroci/novi', { state: { from: `${HERE}?dan=${choosing.weekday}&obrok=${choosing.meal}` } })}
          onClose={() => setChoosing(null)} onPick={(meal) => edit.mutate({ ...choosing, savedMealId: meal.id }, { onSuccess: () => setChoosing(null) })}
        />
      )}
      {opened && (
        <WorkoutOptions
          title={opened.saved.name} kicker={place(opened)} editTo={`/ishrana/obroci/${opened.saved.id}`} editLabel={t('nutritionHub.editMeal')} editNote={t('nutritionHub.editEverywhere')}
          from={`${HERE}?dan=${opened.weekday}`} removeLabel={t('nutritionHub.removeFromDay')} busy={edit.isPending} error={error}
          also={{ label: t('nutritionHub.replaceMeal'), onClick: () => { setChoosing({ weekday: opened.weekday, meal: opened.meal }); setOpened(null) } }}
          onClose={() => setOpened(null)}
          onRemove={() => edit.mutate({ weekday: opened.weekday, meal: opened.meal, savedMealId: null }, {
            onSuccess: () => { setDone({ text: t('nutritionHub.removed', { name: opened.saved.name }), undo: { weekday: opened.weekday, meal: opened.meal, savedMealId: opened.saved.id } }); setOpened(null) },
          })}
        />
      )}
      {done && (
        <ActionFeedback floating kind="info" message={done.text} onDismiss={forget}
          action={{ label: t('workoutOptions.undo'), disabled: edit.isPending, onClick: () => edit.mutate(done.undo, { onSuccess: forget }) }} />
      )}
    </>
  )
}
