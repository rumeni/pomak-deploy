import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { formatDecimal } from '../../lib/format'
import { WEEKDAYS, type Weekday } from '../coach/plansApi'
import type { WeeklyItem } from '../coach/weeklyNutrition'
import type { DayTotals, SavedMealItem } from './model'
import type { MealKey } from './types'

/** Seven columns; on a phone the table is wider than the screen and opens at today. */
export function WeekTable({ today, rows, cell, totals }: {
  today: Weekday | null
  rows: MealKey[]
  cell: (weekday: Weekday, meal: MealKey) => ReactNode
  totals: (weekday: Weekday) => DayTotals
}) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The page before may have been scrolled down: what is written above the table must be seen.
    window.scrollTo(0, 0)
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
          {rows.map((meal) => (
            <tr key={meal} className="h-px">
              {WEEKDAYS.map((weekday) => <td key={weekday} className={`${line} h-full p-1 align-top`}><div className="flex h-full flex-col">{cell(weekday, meal)}</div></td>)}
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

/** A field of the table: its meal with the foods, or an invitation to add one. Without `onClick` only to look at. */
export function MealCell({ name, items, place, onClick }: {
  name?: string
  items: (SavedMealItem & Pick<WeeklyItem, 'alternatives'>)[]
  /** "Sreda · Obrok 2" */
  place: string
  onClick?: () => void
}) {
  const { t } = useTranslation()
  if (!items.length && !name) {
    if (!onClick) return <p className="flex min-h-24 flex-1 items-center justify-center text-muted"><span aria-hidden>–</span><span className="sr-only">{t('diary.weekPlanNone')}</span></p>
    return (
      <button type="button" aria-label={`${t('nutritionHub.addMeal')}: ${place}`} onClick={onClick}
        className="flex min-h-24 w-full flex-1 items-center justify-center rounded-lg p-2 text-sm font-semibold text-brand-dark active:bg-brand-soft">+ {t('nutritionHub.addMeal')}</button>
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
  const look = 'flex min-h-24 w-full flex-1 flex-col items-center gap-0.5 p-2 text-center'
  if (!onClick) return <div className={look}>{content}</div>
  return <button type="button" aria-label={`${name || t('nutritionHub.unnamedMeal')}: ${place}`} onClick={onClick} className={`${look} rounded-lg active:bg-brand-soft`}>{content}</button>
}
