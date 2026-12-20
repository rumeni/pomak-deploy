import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import type { Me } from '../../lib/types'
import { useBackTo } from '../../lib/backNavigation'
import { addDays, formatDecimal, toISODate } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { fmtValue } from '../nutrition/macroFormat'
import { MacroLine } from '../nutrition/MacroLine'
import { useCreateSavedMeal, useLogSavedMeal, useSavedMeals, useWeekPlan, type SavedMeal } from './api'
import { useCoachPlan } from './coachPlan'
import { CoachPlanRow } from './CoachPlanRow'
import { dayLabel } from './dayLabel'
import { DayStatusLine } from './DayStatusLine'
import { MealDeleteDialog, type MealDeletion } from './MealDeleteDialog'
import { MoreButton } from '../training/MoreButton'
import { useLongPress } from '../../lib/useLongPress'
import { useDiaryFeedback } from './feedback'
import { mealForTime, mealLabel, mealSettings, visibleMeals } from './meals'
import { copyEntry, savedItemFromEntry, totals, type DisplayDay } from './model'
import { MAX_SAVED_MEAL_ITEMS, MAX_SAVED_MEAL_NAME_LENGTH, savedMealConflict, savedMealDraftIssue, withRetryMealId } from './savedMealValidation'
import { usePlannedMeals } from './plannedMeals'
import { loadDayEntries, saveDrafts, useDiaryDay } from './store'
import { TargetSuggestions } from './TargetSuggestions'
import { MEALS, type DiaryEntry, type MealKey } from './types'
import { useLogError } from './useLogError'
import { mealTotals, plannedMeal, weekdayOfDate } from './weeklyPlan'

/** One meal of a day (?datum=&obrok=): what was eaten, what was planned, and adding to it. */
export function MealPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const [params, setParams] = useSearchParams()
  const today = toISODate(new Date())
  const date = params.get('datum') ?? today
  const settings = mealSettings(me?.profile.meals)
  const asked = params.get('obrok') as MealKey
  const meal = MEALS.includes(asked) ? asked : mealForTime(settings, new Date())
  const { day, offline } = useDiaryDay(me?.id, date)
  const { notice, publish, dismiss } = useDiaryFeedback(me?.id, date)
  const back = useBackTo(`/ishrana?datum=${date}`)
  const planned = usePlannedMeals(date)
  if (!me || !day) return <LoadingScreen />

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={`${mealLabel(meal, settings, t)} · ${dayLabel(date, today, t)}`} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <nav aria-label={t('diary.meal')} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {visibleMeals(settings, day.entries, planned).map((m) => (
            <button
              key={m.key} type="button" aria-pressed={m.key === meal} onClick={() => { dismiss(); setParams({ datum: date, obrok: m.key }, { replace: true }) }}
              className={`min-h-11 shrink-0 rounded-full px-4 text-sm font-semibold ${m.key === meal ? 'bg-brand text-white' : 'bg-card text-ink ring-1 ring-line'}`}
            >
              {mealLabel(m.key, settings, t)}
            </button>
          ))}
        </nav>
        {offline && <p className="rounded-xl bg-accent/15 px-4 py-2 text-sm">{t('diary.offline')}</p>}
        {notice && <ActionFeedback message={notice.message} kind={notice.kind} detail={notice.kind === 'queued' ? t('feedback.queuedDetail') : undefined} floating onDismiss={dismiss} />}
        <Meal key={`${me.id}:${date}:${meal}`} me={me} date={date} meal={meal} label={mealLabel(meal, settings, t)} day={day} onNotice={publish} />
      </div>
    </div>
  )
}

function Meal({ me, date, meal, label, day, onNotice }: {
  me: Me
  date: string
  meal: MealKey
  label: string
  day: DisplayDay
  onNotice: (message: string, kind?: 'queued' | 'success' | 'info' | 'error') => void
}) {
  const { t } = useTranslation()
  const createSaved = useCreateSavedMeal()
  // The coach's plan, when there is one, takes the place of one's own.
  const coach = useCoachPlan()
  const [saveError, setSaveError] = useState<string | null>(null)
  const copying = useRef(false)
  const [copyPending, setCopyPending] = useState(false)
  // A lost POST response must not cause a second saved-meal ID on retry.
  const pendingSavedMealId = useRef<string | null>(null)
  const entries = day.entries.filter((e) => e.date === date && e.meal === meal)
  const [deleteSelection, setDeleteSelection] = useState<MealDeletion | null>(null)
  const openDelete = () => setDeleteSelection({ meal, label, entries })
  const hold = useLongPress(openDelete)
  const tot = totals(entries)
  const all = totals(day.entries)

  // Kopira isti obrok od juče; kopiranje ne menja status dana.
  const copyYesterday = async () => {
    if (copying.current) return
    copying.current = true
    setCopyPending(true)
    setSaveError(null)
    try {
      const source = (await loadDayEntries(me.id, addDays(date, -1))).filter((e) => e.meal === meal)
      if (!source.length) return onNotice(t('diary.copyNothing'), 'info')
      const now = new Date()
      await saveDrafts(me.id, source.map((e) => copyEntry(e, uuid(), date, meal, now)))
      onNotice(t('diary.copied', { count: source.length }))
    } catch (cause) {
      setSaveError(errorMessage(cause))
    } finally {
      copying.current = false
      setCopyPending(false)
    }
  }

  const saveAsMeal = () => {
    if (createSaved.isPending) return
    setSaveError(null)
    createSaved.reset()
    // Do not leave a previous success banner visible if this attempt fails.
    onNotice('')
    const name = window.prompt(t('diary.saveAsMealPrompt'), label)?.trim()
    if (!name) return
    const issue = savedMealDraftIssue(name, entries.length)
    if (issue === 'nameTooLong') {
      setSaveError(t('diary.savedMealNameTooLong', { max: MAX_SAVED_MEAL_NAME_LENGTH }))
      return
    }
    if (issue === 'tooManyItems') {
      setSaveError(t('diary.savedMealTooManyItems', { max: MAX_SAVED_MEAL_ITEMS }))
      return
    }
    const body = withRetryMealId(pendingSavedMealId.current, uuid(), name, entries.map(savedItemFromEntry))
    pendingSavedMealId.current = body.id
    createSaved.mutate(body, {
      onSuccess: () => {
        pendingSavedMealId.current = null
        onNotice(t('diary.savedMealCreated', { name }), 'success')
      },
      onError: (error) => {
        // A divergent retry cannot overwrite an existing saved meal.
        // Drop this ID so the next user attempt can start anew, while the
        // mutation hook refreshes the existing meal in the saved-meals list.
        if (savedMealConflict(error)) pendingSavedMealId.current = null
      },
    })
  }
  return (
    <>
      <Card className="!p-4">
        <div className="flex items-center justify-between gap-2">
          <p {...(entries.length ? hold : {})} className="dashboard-metric min-w-0 flex-1 tabular-nums">{tot.kcal} <span className="text-base font-medium text-muted">{t('nutrition.kcal')}</span></p>
          {!!entries.length && <MoreButton name={label} onClick={openDelete} />}
        </div>
        <p className="text-sm text-muted"><MacroLine protein={tot.protein.value} carbs={tot.carbs.value} fat={tot.fat.value} /></p>
        <p className="mt-2 border-t border-line pt-2 text-sm text-muted tabular-nums">
          {t('diary.dayTotals')}: <span className="font-semibold text-ink">{formatDecimal(all.kcal)}</span>{day.target && ` / ${formatDecimal(day.target.kcal)}`} {t('nutrition.kcal')}
        </p>
      </Card>

      {!coach.isLoading && !coach.data?.plan && <PlannedRow ownerId={me.id} date={date} meal={meal} entries={entries} onNotice={onNotice} />}
      <CoachPlanRow ownerId={me.id} date={date} meal={meal} entries={entries} onNotice={onNotice} />

      <section className="rounded-2xl bg-card shadow-sm ring-1 ring-line/60">
        <ul className="px-4">
          {entries.length === 0 && <li className="py-4 text-sm text-muted">{t('diary.emptyMeal')}</li>}
          {entries.map((entry) => (
            <EntryRow key={entry.id} entry={entry} pending={day.pendingIds.has(entry.id)} error={day.errors.get(entry.id)} />
          ))}
        </ul>
      </section>
      <Link to={`/ishrana/dodaj?datum=${date}&obrok=${meal}`} className="app-button app-button-primary flex min-h-12 items-center justify-center bg-brand font-semibold text-white">{t('nutritionHub.addFood')}</Link>
      <FormError message={saveError ?? (createSaved.error ? errorMessage(createSaved.error) : null)} />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" className="!px-2" disabled={copyPending} onClick={() => void copyYesterday()}>{t('diary.copyYesterday')}</Button>
        <Button variant="secondary" className="!px-2" disabled={createSaved.isPending || !entries.length} onClick={saveAsMeal}>{t('nutritionHub.saveToMine')}</Button>
      </div>
      {date === toISODate(new Date()) && day.target && <TargetSuggestions date={date} meal={meal} totals={all} target={day.target} />}
      <DayStatusLine date={date} day={day} ownerId={me.id} onNotice={onNotice} />
      {deleteSelection && <MealDeleteDialog ownerId={me.id} date={date} selection={deleteSelection} onClose={() => setDeleteSelection(null)} onNotice={onNotice} />}
    </>
  )
}

/** What the athlete's own weekly plan has for this meal, written in the diary with one tap. */
function PlannedRow({ ownerId, date, meal, entries, onNotice }: { ownerId: string; date: string; meal: MealKey; entries: DiaryEntry[]; onNotice: (message: string) => void }) {
  const { t } = useTranslation()
  const plan = useWeekPlan()
  const meals = useSavedMeals()
  const log = useLogSavedMeal()
  const logError = useLogError()
  const saved: SavedMeal | undefined = plannedMeal(plan.data, meals.data, weekdayOfDate(date), meal)
  if (!saved) return null
  // Everything in it is already written down for this meal: do not invite writing it twice.
  const logged = saved.items.every((item) => entries.some((e) => (item.food ? e.food_id === item.food.id : e.name === item.name)))
  if (logged) return <p className="rounded-2xl bg-brand-soft px-4 py-3 text-sm font-medium text-brand-dark">✓ {t('nutritionHub.planLogged', { name: saved.name })}</p>
  return (
    <section className="rounded-2xl bg-card p-4 ring-1 ring-accent/50">
      <p className="text-xs font-semibold text-muted">{t('nutritionHub.fromMyPlan')}</p>
      <p className="mt-1 font-semibold">{saved.name} <span className="font-normal text-muted tabular-nums">· {mealTotals(saved).kcal} {t('nutrition.kcal')}</span></p>
      <p className="line-clamp-2 text-sm text-muted">{saved.items.map((i) => i.food?.name ?? i.name).filter(Boolean).join(', ')}</p>
      <FormError message={log.isError ? logError(log.error) : null} />
      <Button variant="secondary" className="mt-2 w-full" disabled={log.isPending} onClick={() => log.mutate({ ownerId, saved, date, meal }, { onSuccess: () => onNotice(t('feedback.mealAdded')) })}>{t('diary.logFromPlan')}</Button>
    </section>
  )
}

function EntryRow({ entry, pending, error }: { entry: DiaryEntry; pending: boolean; error?: string }) {
  const { t } = useTranslation()
  const amount = entry.portion_name || (entry.grams ? `${formatDecimal(Number(entry.grams))} g` : '')
  return (
    <li className="border-b border-line last:border-0">
      <Link to={`/ishrana/stavka?stavka=${entry.id}&datum=${entry.date}`} className="flex items-center gap-3 py-2.5 active:bg-brand-soft">
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{entry.name}</span>
          <span className="block text-sm text-muted">
            {amount}
            {amount && ' · '}
            {t('nutrition.proteinShort')} {fmtValue(entry.protein_g)} · {t('nutrition.carbsShort')} {fmtValue(entry.carbs_g)} ·{' '}
            {t('nutrition.fatShort')} {fmtValue(entry.fat_g)}
          </span>
          {pending && !error && <span className="text-xs font-medium text-muted">{t('diary.pending')}</span>}
          {error && <span className="text-xs font-medium text-danger">{t('diary.rejected', { error })}</span>}
        </span>
        <span className="font-semibold tabular-nums">{Math.round(Number(entry.kcal))}</span>
      </Link>
    </li>
  )
}
