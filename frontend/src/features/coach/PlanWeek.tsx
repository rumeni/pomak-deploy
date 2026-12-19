import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { planDate, weekdayOf } from './plans'
import { WEEKDAYS, type PlanVersion } from './plansApi'

/** One plan version: its dates, the reason for it, and the week (today highlighted when current). */
export function PlanWeek({ version, highlightToday = false, previewTo }: { version: PlanVersion; highlightToday?: boolean; previewTo?: string }) {
  const { t } = useTranslation()
  const today = weekdayOf(new Date())
  const weeks = version.program_weeks ?? []
  return (
    <div>
      {previewTo ? <Link to={previewTo} className="block min-h-11 py-2 font-semibold text-brand-dark underline">{version.name} ›</Link> : <p className="font-semibold">{version.name}</p>}
      <p className="text-xs text-muted">
        {version.valid_until
          ? t('coachSpace.plan.range', { from: planDate(version.valid_from), until: planDate(version.valid_until) })
          : t('coachSpace.plan.from', { from: planDate(version.valid_from) })}
      </p>
      {weeks.length > 1 && <p className="mt-1 text-sm font-semibold">{t('coachSpace.plan.weekOf', { week: version.week, count: weeks.length })}</p>}
      {version.reason && <p className="mt-1 text-sm">„{version.reason}“</p>}
      {version.days.length === 0 && weeks.length < 2 ? (
        <p className="mt-2 text-sm text-muted">{t('coachSpace.plan.paused')}</p>
      ) : (
        <ul className="mt-2 grid grid-cols-1 gap-1 text-sm">
          {(version.sequential ? version.days.map((d) => d.weekday) : WEEKDAYS).map((weekday, index) => {
            const day = version.days.find((d) => d.weekday === weekday)
            const isToday = highlightToday && weekday === (version.sequential ? version.next_weekday : today)
            return (
              <li key={weekday} className={`flex gap-2 rounded-lg px-2 py-1 ${isToday ? 'bg-brand-soft font-semibold' : ''}`}>
                <span className={`${version.sequential ? 'w-20' : 'w-10'} shrink-0 text-muted`}>{version.sequential ? `${t('myProgram.workout')} ${index + 1}` : t(`coachSpace.weekdayShort.${weekday}`)}</span>
                <span className={day?.routine ? '' : 'text-muted'}>
                  {day ? day.routine?.name ?? t('coachSpace.plan.routineGone') : t('coachSpace.templates.rest')}
                </span>
              </li>
            )
          })}
        </ul>
      )}
      {weeks.length > 1 && (
        <details className="mt-2">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-semibold">{t('coachSpace.plan.allWeeks')}</summary>
          <ul className="flex flex-col gap-2 text-sm">
            {weeks.map((days, i) => (
              <li key={i}>
                <span className="font-semibold">{t('myProgram.week', { week: i + 1 })}</span>
                <span className="block text-muted">
                  {days.length ? days.map((d, index) => `${version.sequential ? index + 1 : t(`coachSpace.weekdayShort.${d.weekday}`)}: ${d.name}`).join(' · ') : t('coachSpace.templates.rest')}
                </span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
