import { useTranslation } from 'react-i18next'

import { fromISODate, getFormatLocale, toISODate } from '../../lib/format'
import { logState, type LoggedDay, type LogState } from './logState'

const MARK: Record<LogState, string> = {
  complete: 'bg-brand text-white', partial: 'bg-brand-soft text-brand-dark', none: 'text-muted ring-1 ring-line', future: 'text-muted opacity-50',
}
const SIGN: Record<Exclude<LogState, 'partial'>, string> = { complete: '✓', none: '–', future: '·' }
/** Drawn, because phones have this sign only as a tiny one. */
const HALF = <svg viewBox="0 0 24 24" className="size-4"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2.5" /><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor" /></svg>

/** The week's days by how much was logged. An empty day only means there is no record of it. */
export function NutritionDays({ days }: { days: LoggedDay[] }) {
  const { t } = useTranslation()
  const today = toISODate(new Date())
  const states = days.map((d) => ({ date: d.date, state: logState(d, today) }))
  const count = (state: LogState) => states.filter((d) => d.state === state).length
  return (
    <>
      <ol className="flex gap-1">
        {states.map(({ date, state }) => (
          <li key={date} className="flex-1 text-center">
            <span className="block text-xs text-muted" aria-hidden>{fromISODate(date).toLocaleDateString(getFormatLocale(), { weekday: 'short' })}</span>
            <span className={`mt-1 flex h-9 items-center justify-center rounded-lg text-sm font-bold ${MARK[state]}`} aria-hidden>{state === 'partial' ? HALF : SIGN[state]}</span>
            <span className="sr-only">{fromISODate(date).toLocaleDateString(getFormatLocale(), { weekday: 'long' })}: {t(`desk.nutrition.day.${state}`)}</span>
          </li>
        ))}
      </ol>
      <p className="mt-2 text-sm">
        {t('desk.nutrition.counts', { complete: count('complete'), partial: count('partial'), none: count('none') })}
      </p>
      {count('none') > 0 && <p className="text-xs text-muted">{t('desk.nutrition.emptyNote')}</p>}
    </>
  )
}
