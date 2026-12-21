import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'

import { Button, Card, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { fromISODate, getFormatLocale } from '../../lib/format'
import { changeLabel, useCoachStats, type StatKind, type StatPeriod } from './statsApi'

const SHOWN: StatKind[] = ['view', 'favorite', 'request', 'accepted']

/** The coach's profile: how many people saw, saved and asked, and from where. */
export function CoachStatsCard() {
  const { t } = useTranslation()
  const [days, setDays] = useState<StatPeriod>(7)
  const stats = useCoachStats(days)
  const data = stats.data
  const peak = Math.max(1, ...(data?.views_by_day.map((d) => d.count) ?? [1]))
  const { hash } = useLocation()
  const loaded = !!data
  useEffect(() => {
    // Opened from the coach home: bring the card into view once it is there.
    if (hash === '#statistika' && loaded) document.getElementById('statistika')?.scrollIntoView({ block: 'start' })
  }, [hash, loaded])
  const weekday = new Intl.DateTimeFormat(getFormatLocale(), { weekday: 'narrow' })
  const dayMonth = new Intl.DateTimeFormat(getFormatLocale(), { day: 'numeric', month: 'numeric' })

  return (
    <section id="statistika" className="scroll-mt-20">
      <Card title={t('coachSpace.profileStats.title')}>
        <div role="tablist" aria-label={t('coachSpace.profileStats.period')} className="grid grid-cols-2 gap-1.5">
          {([7, 30] as StatPeriod[]).map((value) => (
            <button key={value} type="button" role="tab" aria-selected={days === value} onClick={() => setDays(value)}
              className={`min-h-10 whitespace-nowrap rounded-full border px-3 text-sm font-semibold ${days === value ? 'border-brand bg-brand text-white' : 'border-line bg-card'}`}>
              {t('coachSpace.profileStats.lastDays', { count: value })}
            </button>
          ))}
        </div>

        {stats.isLoading ? (
          <div aria-busy="true" aria-label={t('common.loading')} className="mt-3 h-40 animate-pulse rounded-2xl bg-surface motion-reduce:animate-none" />
        ) : stats.isError || !data ? (
          <div className="mt-3"><FormError message={errorMessage(stats.error)} />
            <Button variant="secondary" size="sm" className="mt-2" onClick={() => void stats.refetch()}>{t('common.retry')}</Button></div>
        ) : (
          <>
            <dl className="mt-3 grid grid-cols-2 gap-2">
              {SHOWN.map((kind) => {
                const change = changeLabel(data.totals[kind], data.previous[kind])
                return (
                  <div key={kind} className={`rounded-2xl bg-surface p-3 ${kind === 'view' ? 'col-span-2' : ''}`}>
                    <dt className="text-xs font-semibold text-muted">{t(`coachSpace.profileStats.kind_${kind}`)}</dt>
                    <dd className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-display text-2xl font-bold tabular-nums">{data.totals[kind]}</span>
                      {change && <span className="text-xs font-semibold text-muted" title={t('coachSpace.profileStats.vsBefore')}>{change}</span>}
                    </dd>
                  </div>
                )
              })}
            </dl>
            <p className="mt-1 text-xs text-muted">{t('coachSpace.profileStats.vsBefore')}</p>

            {data.totals.view > 0 && (
              <>
                <h3 className="mt-4 text-sm font-semibold">{t('coachSpace.profileStats.viewsByDay')}</h3>
                <ol className="mt-2 flex h-24 items-end gap-0.5" aria-label={t('coachSpace.profileStats.viewsByDay')}>
                  {data.views_by_day.map((day) => (
                    <li key={day.date} className="flex h-full flex-1 flex-col justify-end"
                      aria-label={`${dayMonth.format(fromISODate(day.date))}: ${day.count}`}>
                      <span className={`block rounded-t ${day.count ? 'bg-accent' : 'bg-line'}`} style={{ height: `${Math.max(4, (day.count / peak) * 100)}%` }} />
                    </li>
                  ))}
                </ol>
                {days === 7 && (
                  <div className="mt-1 flex gap-0.5 text-center text-[11px] text-muted" aria-hidden>
                    {data.views_by_day.map((day) => <span key={day.date} className="flex-1">{weekday.format(fromISODate(day.date))}</span>)}
                  </div>
                )}

                <h3 className="mt-4 text-sm font-semibold">{t('coachSpace.profileStats.sources')}</h3>
                <ul className="mt-2 flex flex-col gap-2">
                  {data.sources.map((row) => (
                    <li key={row.source} className="text-sm">
                      <div className="flex justify-between gap-3"><span>{t(`coachSpace.profileStats.source_${row.source}`)}</span><span className="tabular-nums font-semibold">{row.count}</span></div>
                      <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
                        <span className="block h-full rounded-full bg-accent" style={{ width: `${Math.round((row.count / data.totals.view) * 100)}%` }} />
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {data.totals.view === 0 && <p className="mt-3 text-sm text-muted">{t('coachSpace.profileStats.empty')}</p>}
            <p className="mt-3 text-xs text-muted">{t('coachSpace.profileStats.privacy')}</p>
          </>
        )}
      </Card>
    </section>
  )
}

/** Coach home: last week's views and requests in one line, leading to the full card. */
export function CoachStatsSummary() {
  const { t } = useTranslation()
  const stats = useCoachStats(7)
  if (!stats.data) return null
  const { totals } = stats.data
  return (
    <Link to="/trener/profil#statistika" className="app-card flex items-center justify-between gap-3 !p-4 active:bg-brand-soft">
      <span className="min-w-0">
        <span className="block font-semibold">{t('coachSpace.profileStats.homeTitle')}</span>
        <span className="block text-sm text-muted">{t('coachSpace.profileStats.homeLine', { views: totals.view, requests: totals.request })}</span>
      </span>
      <span aria-hidden className="text-xl text-muted">›</span>
    </Link>
  )
}
