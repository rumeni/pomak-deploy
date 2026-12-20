import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'

import nutritionPhoto from '../../assets/photos/nutrition.webp'
import { ActionFeedback } from '../../components/ActionFeedback'
import { HubLink } from '../../components/HubLink'
import { Card, PageHeader } from '../../components/ui'
import { Arc } from '../../components/Viz'
import { MACRO_COLORS } from '../../components/macroColors'
import { useLongPress } from '../../lib/useLongPress'
import { MoreButton } from '../training/MoreButton'
import { MealDeleteDialog, type MealDeletion } from './MealDeleteDialog'
import { useAuth } from '../../lib/auth'
import { errorMessage } from '../../lib/api'
import { addDays, formatDecimal, toISODate } from '../../lib/format'
import { useSavedMeals, useWeekPlan } from './api'
import { dayLabel } from './dayLabel'
import { NUTRITION_PLAN_ICON } from './planIcon'
import { useCoachPlan } from './coachPlan'
import { useDiaryFeedback } from './feedback'
import { coachGroceries, personalGroceries } from './groceryList'
import { IMPORT_ICON } from '../import/icon'
import { mealLabel, mealSettings, visibleMeals } from './meals'
import { mealUrl } from './mealUrl'
import { usePlannedMeals } from './plannedMeals'
import { roundParts, totals, type DayTotals as Totals, type DisplayDay, type MacroTotal } from './model'
import { discardRejectedDayOps, useDiaryDay } from './store'
import { RemainingLine } from './TargetSuggestions'
import type { DayTarget, DiaryEntry, MealKey, MealSetting } from './types'
import { dayTotals, itemsTotals, planItems, weekdayOfDate } from './weeklyPlan'

const ICONS = {
  // a calendar, an apple, a shopping cart
  plan: NUTRITION_PLAN_ICON,
  meals: 'M12 7.5C11 6.7 9.6 6 8 6 5.3 6 3.5 8 3.5 11c0 4.5 2.8 10 5.3 10 1.2 0 2-.8 3.2-.8s2 .8 3.2.8c2.5 0 5.3-5.5 5.3-10 0-3-1.8-5-4.5-5-1.6 0-3 .7-4 1.5zM12 7.5c0-2.2.8-4 3-4.8',
  groceries: 'M4 5h2l2 11h10l2-8H7M10 20h.01M17 20h.01',
}

/** Nutrition: what was eaten today, then the weekly plan, one's own meals and the shopping list. */
export function DiaryPage() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const [params, setParams] = useSearchParams()
  const today = toISODate(new Date())
  const date = params.get('datum') ?? today
  const { day, offline } = useDiaryDay(me?.id, date)
  const settings = mealSettings(me?.profile.meals)
  const { notice, publish, dismiss } = useDiaryFeedback(me?.id, date)
  const plan = useWeekPlan()
  const meals = useSavedMeals()

  const go = (n: number) => { dismiss(); setParams({ datum: addDays(date, n) }, { replace: true }) }
  const coach = useCoachPlan().data
  const coachPlan = coach?.plan
  const planned = (coachPlan ? itemsTotals(planItems(coachPlan.items, weekdayOfDate(today))) : dayTotals(plan.data, meals.data, weekdayOfDate(today))).kcal
  const groceries = (coachPlan ? coachGroceries(coachPlan.items, {}) : personalGroceries(plan.data ?? [], meals.data ?? [])).rows.length

  return (
    <>
      <PageHeader title={t('nutrition.title')} subtitle={t('nutritionHub.subtitle')} photo={nutritionPhoto} />
      <div className="flex flex-col gap-3 px-4 pb-8">
        {offline && <p className="rounded-2xl bg-accent/12 px-4 py-2 text-sm">{t('diary.offline')}</p>}
        {notice && <ActionFeedback message={notice.message} kind={notice.kind} detail={notice.kind === 'queued' ? t('feedback.queuedDetail') : undefined} floating onDismiss={dismiss} />}
        {day && day.errors.size > 0 && me && (
          <div role="alert" className="rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm">
            <p>{t('diary.rejectedChanges', { count: day.errors.size })}</p>
            {[...day.errors.entries()].map(([id, message]) => (
              <p key={id} className="mt-1 text-muted">{message}</p>
            ))}
            <button type="button" className="mt-2 underline" onClick={() => {
              void discardRejectedDayOps(me.id, date).catch((cause) => publish(errorMessage(cause), 'error'))
            }}>
              {t('diary.dismissRejected')}
            </button>
          </div>
        )}

        <Card className="!p-4">
          <div className="-mx-2 -mt-2 mb-1 flex items-center justify-between">
            <NavButton label={t('diary.prevDay')} path="M15 18l-6-6 6-6" onClick={() => go(-1)} />
            <p className="text-center font-semibold">{dayLabel(date, today, t)}</p>
            <NavButton label={t('diary.nextDay')} path="M9 18l6-6-6-6" onClick={() => go(1)} />
          </div>
          {day && (
            <>
              <DayTotals totals={totals(day.entries)} target={day.target ?? null} past={date < today} />
              {me && <MealTiles key={`${me.id}:${date}`} ownerId={me.id} date={date} day={day} settings={settings} onNotice={publish} />}
              <Link to="/profil/obroci" className="mt-1 flex min-h-11 items-center justify-center text-sm font-semibold text-accent">
                {t('mealSettings.manage')}
              </Link>
            </>
          )}
        </Card>

        <HubLink to="/ishrana/plan" icon={ICONS.plan} title={t('diary.weekPlanTitle')} accent
          text={planned ? t(coachPlan ? 'nutritionHub.coachPlanToday' : 'nutritionHub.planToday', { kcal: formatDecimal(planned) }) : t(coachPlan ? 'nutritionHub.coachPlanText' : 'nutritionHub.planText')} />
        <HubLink to="/ishrana/obroci" icon={ICONS.meals} title={t('nutritionHub.meals')}
          text={meals.data?.length ? t('nutritionHub.mealsCount', { count: meals.data.length }) : t('nutritionHub.mealsText')} />
        <HubLink to="/ishrana/kupovina" icon={ICONS.groceries} title={t('diary.groceryTitle')}
          text={groceries ? t('nutritionHub.groceriesCount', { count: groceries }) : t('nutritionHub.groceriesText')} />
        {!coach?.connected && <HubLink to="/ishrana/unos" icon={IMPORT_ICON} title={t('importPlan.nutrition.title')} text={t('importPlan.files')} />}
      </div>
    </>
  )
}

/**
 * The day's meals side by side: the name opens the meal, "+" adds to it at once. Their calories are
 * rounded so that they add up to the day's total above them.
 */
function MealTiles({ ownerId, date, day, settings, onNotice }: { ownerId: string; date: string; day: DisplayDay; settings: MealSetting[]; onNotice: (message: string, kind?: 'queued' | 'info') => void }) {
  const { t } = useTranslation()
  const [selection, setSelection] = useState<MealDeletion | null>(null)
  const meals = visibleMeals(settings, day.entries, usePlannedMeals(date))
  const kcal = roundParts(meals.map((m) => day.entries.filter((e) => e.meal === m.key).reduce((sum, e) => sum + Number(e.kcal), 0)))
  return (
    <>
      <ul className="mt-4 grid gap-2" style={{ gridTemplateColumns: `repeat(${meals.length <= 4 ? Math.max(meals.length, 1) : 3}, minmax(0, 1fr))` }}>
        {meals.map((m, i) => {
          const label = mealLabel(m.key, settings, t)
          const entries = day.entries.filter((e) => e.date === date && e.meal === m.key)
          return <MealTile key={m.key} date={date} meal={m.key} label={label} kcal={kcal[i]} entries={entries} onHold={() => setSelection({ meal: m.key, label, entries })} />
        })}
      </ul>
      {selection && <MealDeleteDialog ownerId={ownerId} date={date} selection={selection} onClose={() => setSelection(null)} onNotice={onNotice} />}
    </>
  )
}

function MealTile({ date, meal, label, kcal, entries, onHold }: { date: string; meal: MealKey; label: string; kcal: number; entries: DiaryEntry[]; onHold: () => void }) {
  const { t } = useTranslation()
  const hold = useLongPress(onHold)
  const eaten = entries.length > 0
  return (
    <li className="flex flex-col overflow-hidden rounded-2xl bg-surface">
      <Link to={mealUrl(date, meal)} draggable={false} {...(eaten ? hold : {})} aria-label={`${label}: ${kcal} ${t('nutrition.kcal')}`} className="flex min-h-14 flex-col items-center justify-center px-1 pt-2 text-center active:bg-brand-soft">
        <span className="w-full truncate text-xs font-medium text-muted">{label}</span>
        <span className={`tabular-nums ${eaten ? 'font-bold' : 'text-muted'}`}>{eaten ? kcal : '–'}</span>
      </Link>
      <div className={`grid ${eaten ? 'grid-cols-2' : 'grid-cols-1'}`}>
        <Link to={`/ishrana/dodaj?datum=${date}&obrok=${meal}`} aria-label={t('diary.addTitle', { meal: label })} className="flex min-h-11 items-center justify-center text-xl font-semibold text-accent active:bg-brand-soft">+</Link>
        {eaten && <MoreButton compact name={label} onClick={onHold} />}
      </div>
    </li>
  )
}

function NavButton({ label, path, onClick }: { label: string; path: string; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} onClick={onClick} className="flex size-12 items-center justify-center rounded-xl active:bg-brand-soft">
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d={path} />
      </svg>
    </button>
  )
}

/** Zbir dana i cilj. Razlika do cilja je neutralna: bez crvenog upozorenja za prekoračenje. */
function DayTotals({ totals: tot, target, past }: { totals: Totals; target: DayTarget | null; past: boolean }) {
  const { t } = useTranslation()
  const macros: [string, MacroTotal, number | null, string][] = [
    [t('nutrition.protein'), tot.protein, target?.protein_g ?? null, MACRO_COLORS.protein],
    [t('nutrition.carbs'), tot.carbs, target?.carbs_g ?? null, MACRO_COLORS.carbs],
    [t('nutrition.fat'), tot.fat, target?.fat_g ?? null, MACRO_COLORS.fat],
  ]
  const anyUnknown = macros.some(([, m]) => m.unknown > 0)
  const progress = target && target.kcal > 0 ? Math.min(100, Math.max(0, tot.kcal / target.kcal * 100)) : 0
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted">{t('diary.dayTotals')}</p>
        {(target || !past) && (
          <Link to="/ishrana/cilj" className="-my-2 flex min-h-11 items-center text-sm font-semibold text-brand-dark">
            {target ? t('diary.targetLink') : t('diary.setTarget')}
          </Link>
        )}
      </div>
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          <p className="dashboard-metric tabular-nums">
            {tot.kcal}
            {target && <span className="text-xl font-semibold text-muted"> / {formatDecimal(target.kcal)}</span>}{' '}
            <span className="text-base font-medium text-muted">{t('nutrition.kcal')}</span>
          </p>
          {target && <RemainingLine totals={tot} target={target} />}
        </div>
        {target && (
          <div role="progressbar" aria-label={t('diary.dayTotals')} aria-valuenow={Math.round(progress)} aria-valuemin={0} aria-valuemax={100}>
            <Arc value={progress} max={100} size={96} stroke={10} label={`${Math.round(progress)}%`}>
              <span className="font-display text-xl leading-none tabular-nums">{Math.round(progress)}%</span>
            </Arc>
          </div>
        )}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        {macros.map(([label, m, goal, color]) => (
          <div key={label} className="min-w-0">
            <dt className="flex items-center gap-1.5 truncate text-xs text-muted"><span className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />{label}</dt>
            <dd className="font-semibold tabular-nums">
              {formatDecimal(m.value)}
              {goal !== null && <span className="font-normal text-muted"> / {formatDecimal(goal)}</span>} g
            </dd>
            {goal !== null && goal > 0 && m.unknown === 0 && <dd className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-brand-soft"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.min(100, Math.max(0, m.value / goal * 100))}%`, background: color }} /></dd>}
            {m.unknown > 0 && <dd className="text-xs text-muted">{t('diary.unknownMacro', { count: m.unknown })}</dd>}
          </div>
        ))}
      </dl>
      {anyUnknown && <p className="mt-2 text-xs text-muted">{t('diary.unknownNote')}</p>}
    </>
  )
}
