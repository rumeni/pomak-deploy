import { createContext, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { formatDecimal } from '../../lib/format'
import { WEEKDAYS, type Weekday } from '../coach/plansApi'
import type { WeeklyItem } from '../coach/weeklyNutrition'
import type { DayTotals, SavedMealItem } from './model'
import { MEALS, type MealKey } from './types'

// On a phone each meal is its own card, so an empty one needs no table-height box.
const Compact = createContext(false)

// The seven columns need about 68rem; on anything narrower the plan is shown one day at a time.
export const WEEK_TABLE_WIDE = '(min-width: 72rem)'
const WIDE = WEEK_TABLE_WIDE
function subscribeWide(onChange: () => void) {
  const media = window.matchMedia?.(WIDE)
  media?.addEventListener?.('change', onChange)
  return () => media?.removeEventListener?.('change', onChange)
}
const isWide = () => window.matchMedia?.(WIDE).matches ?? true

type WeekTableProps = {
  today: Weekday | null
  rows: MealKey[]
  cell: (weekday: Weekday, meal: MealKey) => ReactNode
  totals: (weekday: Weekday) => DayTotals
  /**
   * The day shown on a phone, when the page keeps it (e.g. in its address) so that coming back
   * from making or editing a meal opens the same day. Without it the plan opens at today.
   */
  day?: Weekday | null
  onDayChange?: (day: Weekday) => void
}

/** The week's meal plan: seven columns on a wide screen, one day at a time on a phone. */
export function WeekTable(props: WeekTableProps) {
  const wide = useSyncExternalStore(subscribeWide, isWide, () => true)
  useEffect(() => {
    // The page before may have been scrolled down: what is written above the plan must be seen.
    window.scrollTo(0, 0)
  }, [])
  return wide ? <WideTable {...props} /> : <DayPlan {...props} />
}

/** Kcal and macros of one day, with a note when some food has no value for a macro. */
function DayTotalsLines({ tot }: { tot: DayTotals }) {
  const { t } = useTranslation()
  return (
    <>
      <span className="block">{formatDecimal(tot.kcal)} {t('nutrition.kcal')}</span>
      {([['proteinShort', tot.protein], ['carbsShort', tot.carbs], ['fatShort', tot.fat]] as const).map(([name, macro]) => (
        <span key={name} className="block">{t(`nutrition.${name}`)} = {formatDecimal(macro.value)} g{macro.unknown > 0 && '*'}</span>
      ))}
      {[tot.protein, tot.carbs, tot.fat].some((m) => m.unknown > 0) && <span className="block text-xs font-normal text-muted">* {t('nutritionHub.unknownMacro')}</span>}
    </>
  )
}

/** A phone: the seven days as a row of buttons that fit the screen, and the chosen day's meals as cards. */
function DayPlan({ today, rows, cell, totals, day: kept, onDayChange }: WeekTableProps) {
  const { t } = useTranslation()
  const [own, setOwn] = useState<Weekday>(today ?? WEEKDAYS[0])
  const day = kept ?? own
  const setDay = (next: Weekday) => { setOwn(next); onDayChange?.(next) }
  const tot = totals(day)
  return (
    <section aria-label={t('diary.weekPlanTitle')} className="mx-auto flex w-full max-w-xl flex-col gap-3 px-4">
      <div role="tablist" aria-label={t('diary.weekPlanTitle')} className="grid grid-cols-7 gap-1 rounded-2xl bg-card p-1 ring-1 ring-line">
        {WEEKDAYS.map((weekday) => (
          <button key={weekday} type="button" role="tab" aria-selected={weekday === day} aria-label={t(`mySchedule.dayAria.${weekday}`)}
            onClick={() => setDay(weekday)}
            className={`relative min-h-11 min-w-0 rounded-xl text-sm font-semibold ${weekday === day ? 'bg-brand text-white' : 'text-ink active:bg-brand-soft'}`}>
            {t(`coachSpace.weekdayShort.${weekday}`)}
            {weekday === today && <span aria-hidden className={`absolute bottom-1 left-1/2 size-1 -translate-x-1/2 rounded-full ${weekday === day ? 'bg-white' : 'bg-accent'}`} />}
          </button>
        ))}
      </div>
      <h3 className="px-1 text-lg font-bold">
        {t(`mySchedule.dayAria.${day}`)}
        {day === today && <span className="ml-2 text-sm font-semibold text-muted">{t('diary.today')}</span>}
      </h3>
      <Compact.Provider value>
        {rows.map((meal) => (
          <div key={meal} className="app-card flex flex-col !p-2">
            <p className="px-2 pt-1 text-xs font-semibold text-muted">{t('nutritionHub.mealNumber', { number: MEALS.indexOf(meal) + 1 })}</p>
            {cell(day, meal)}
          </div>
        ))}
      </Compact.Provider>
      <div className="rounded-2xl bg-brand-soft px-4 py-3 text-sm tabular-nums">
        <p className="font-bold">{t('nutritionHub.total')}: {formatDecimal(tot.kcal)} {t('nutrition.kcal')}</p>
        <p className="mt-0.5 text-muted">
          {([['proteinShort', tot.protein], ['carbsShort', tot.carbs], ['fatShort', tot.fat]] as const)
            .map(([name, macro]) => `${t(`nutrition.${name}`)} ${formatDecimal(macro.value)} g${macro.unknown > 0 ? '*' : ''}`).join(' · ')}
        </p>
        {[tot.protein, tot.carbs, tot.fat].some((m) => m.unknown > 0) && <p className="mt-1 text-xs text-muted">* {t('nutritionHub.unknownMacro')}</p>}
      </div>
    </section>
  )
}

/** Seven columns side by side, opened at today. */
function WideTable({ today, rows, cell, totals }: WeekTableProps) {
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
              <th key={weekday} scope="col" data-today={weekday === today || undefined} className={`${line} px-1 py-3 text-sm font-bold ${weekday === today ? 'bg-accent text-black' : 'bg-brand-soft text-ink'}`}>
                {t(`mySchedule.dayAria.${weekday}`)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((meal) => (
            <tr key={meal} className="h-px">
              {WEEKDAYS.map((weekday) => <td key={weekday} className={`${line} h-full p-1 align-top`}><div className="flex h-full flex-col">{cell(weekday, meal)}</div></td>)}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            {WEEKDAYS.map((weekday) => (
              <td key={weekday} className={`${line} bg-brand-soft px-1 py-3 text-center align-top text-sm font-bold tabular-nums`}>
                <span className="block">{t('nutritionHub.total')}:</span>
                <DayTotalsLines tot={totals(weekday)} />
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

/** A field of the table: its meal with the foods, or an invitation to add one. Without `onClick` only to look at. */
export function MealCell({ name, items, place, onClick }: {
  name?: string
  items: (SavedMealItem & Pick<WeeklyItem, 'alternatives'>)[]
  /** "Sreda · Obrok 2" */
  place: string
  onClick?: () => void
}) {
  const { t } = useTranslation()
  const compact = useContext(Compact)
  const height = compact ? 'min-h-12' : 'min-h-24'
  if (!items.length && !name) {
    if (!onClick) {
      return compact
        ? <p className="px-2 pb-2 pt-1 text-sm text-muted">{t('diary.weekPlanNone')}</p>
        : <p className="flex min-h-24 flex-1 items-center justify-center text-muted"><span aria-hidden>–</span><span className="sr-only">{t('diary.weekPlanNone')}</span></p>
    }
    return (
      <button type="button" aria-label={`${t('nutritionHub.addMeal')}: ${place}`} onClick={onClick}
        className={`flex ${height} w-full flex-1 items-center justify-center rounded-lg p-2 text-sm font-semibold text-brand-dark active:bg-brand-soft`}>+ {t('nutritionHub.addMeal')}</button>
    )
  }
  const grams = (value: string) => `${formatDecimal(Number(value))} g`
  const gone = t('coachSpace.weekNutrition.unavailable')
  const content = (
    <>
      {name && <span className="font-semibold leading-tight [overflow-wrap:anywhere]">{name}</span>}
      {items.map((item, i) => (
        <span key={i} className="block text-sm leading-snug text-muted [overflow-wrap:anywhere]">
          {item.food?.name ?? (item.name || gone)}{(item.portion_name || item.grams) && ` ${item.portion_name || grams(item.grams!)}`}
          {item.alternatives?.map((o) => ` ${t('coachSpace.weekNutrition.or')} ${o.food?.name ?? gone} ${grams(o.grams)}`)}
        </span>
      ))}
    </>
  )
  const look = compact
    ? 'flex w-full flex-col items-start gap-0.5 p-2 text-left'
    : 'flex min-h-24 w-full flex-1 flex-col items-center gap-0.5 p-2 text-center'
  if (!onClick) return <div className={look}>{content}</div>
  return <button type="button" aria-label={`${name || t('nutritionHub.unnamedMeal')}: ${place}`} onClick={onClick} className={`${look} rounded-lg active:bg-brand-soft`}>{content}</button>
}
