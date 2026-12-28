import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Card } from '../../components/ui'
import { LineChart } from '../../components/LineChart'
import { addDays, formatDecimal, formatShortDate, toISODate } from '../../lib/format'
import { describeLogged } from '../workout/model'
import { bothSides } from '../training/labels'
import { formatRpe, parseRpe } from '../workout/rpe'
import type { ExerciseProgress, RecordKey } from './api'
import { formatRecordValue } from './format'
import { ExerciseDemo } from '../training/ExerciseImage'
import { ExerciseInstructions } from '../training/ExerciseInstructions'

const RECORD_ORDER: RecordKey[] = [
  'heaviest',
  'e1rm',
  'best_set_volume',
  'session_volume',
  'most_reps',
  'session_reps',
  'longest_distance',
  'longest_duration',
]

const CHART_PERIODS = ['30', '90', '180', 'all'] as const
type ChartPeriod = typeof CHART_PERIODS[number]

/** One exercise over time: records, a chart per workout and the sets of the last workouts. Also
 * for a coach looking at a client (`sessionLink` leads to where a workout opens for the viewer). */
export function ExerciseProgressView({ data, sessionLink }: { data: ExerciseProgress; sessionLink: (sessionId: string) => string }) {
  const { t } = useTranslation()
  const [showE1rm, setShowE1rm] = useState(false)
  const [period, setPeriod] = useState<ChartPeriod>('all')
  const repsUnit = t('routine.phReps')
  const { exercise, records, chart, history } = data
  const recordKeys = RECORD_ORDER.filter((k) => records[k])
  const since = period === 'all' ? '' : addDays(toISODate(new Date()), 1 - Number(period))
  const within = (list: { date: string; value: string | number }[]) =>
    list.filter((p) => p.date >= since).map((p) => ({ date: p.date, value: Number(p.value) }))
  const points = within(chart.points)
  const e1rmPoints = within(data.e1rm_chart ?? [])
  const hasChart = chart.points.length > 1 || (data.e1rm_chart?.length ?? 0) > 1
  const canShowE1rm = e1rmPoints.length > 1

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
      <ExerciseDemo exercise={exercise} compact />
      {exercise.instructions && (
        <details className="rounded-2xl bg-card px-4 shadow-sm ring-1 ring-line/60">
          <summary className="min-h-12 cursor-pointer py-3 font-semibold text-brand-dark">{t('exerciseInfo.howTo')}</summary>
          <div className="pb-4">
            <ExerciseInstructions text={exercise.instructions} />
          </div>
        </details>
      )}
      {exercise.load_mode === 'per_side' && <p className="text-sm text-muted">{t('progress.perSideNote')}</p>}
      {exercise.unilateral && <p className="text-sm text-muted">{t('routine.perSideHint')}</p>}

      {recordKeys.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">{t('progress.records')}</h2>
          <dl className="grid grid-cols-2 gap-2">
            {recordKeys.map((key) => {
              const r = records[key]!
              return (
                <div key={key} className="rounded-2xl bg-card p-3 shadow-sm ring-1 ring-line/60">
                  <dt className="text-xs text-muted">{t(`progress.record_${key}`)}</dt>
                  <dd className="text-xl font-bold tabular-nums">{formatRecordValue(key, r.value, repsUnit)}</dd>
                  <dd className="text-xs text-muted tabular-nums">
                    {r.weight !== undefined && r.reps !== undefined && key !== 'heaviest'
                      && `${formatDecimal(Number(r.weight))} × ${bothSides(String(r.reps), exercise)}${parseRpe(r.rpe) !== null ? ` @ ${formatRpe(parseRpe(r.rpe)!)}` : ''} · `}
                    {key === 'heaviest' && r.reps !== undefined && `× ${bothSides(String(r.reps), exercise)} · `}
                    {formatShortDate(r.date)}
                  </dd>
                </div>
              )
            })}
          </dl>
          {records.e1rm && <p className="text-xs text-muted">{t('progress.e1rmNote')}</p>}
        </section>
      )}

      {hasChart && (
        <Card>
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 className="font-semibold">{t(showE1rm && canShowE1rm ? 'progress.chart_e1rm' : `progress.chart_${chart.metric}`)}</h2>
            {canShowE1rm && points.length > 1 && (
              <div className="flex rounded-lg bg-surface p-0.5 text-xs font-semibold" role="group">
                {[false, true].map((e1rm) => (
                  <button
                    key={String(e1rm)}
                    type="button"
                    aria-pressed={showE1rm === e1rm}
                    onClick={() => setShowE1rm(e1rm)}
                    className={`min-h-9 rounded-md px-3 ${showE1rm === e1rm ? 'bg-card shadow-sm' : 'text-muted'}`}
                  >
                    {e1rm ? '1RM' : t('progress.chartWeight')}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="mb-3 flex gap-1.5" role="group" aria-label={t('stats.period')}>
            {CHART_PERIODS.map((p) => (
              <button key={p} type="button" aria-pressed={period === p} onClick={() => setPeriod(p)}
                className={`min-h-10 flex-1 rounded-xl text-sm font-semibold ${period === p ? 'bg-brand text-white' : 'bg-surface ring-1 ring-line'}`}>
                {t(`stats.period_${p}`)}
              </button>
            ))}
          </div>
          {points.length < 2 && !canShowE1rm ? (
            <p className="text-sm text-muted">{t('desk.exercises.fewInPeriod')}</p>
          ) : showE1rm && canShowE1rm || points.length < 2 ? (
            <LineChart points={e1rmPoints} format={(v) => `${formatDecimal(Math.round(v * 10) / 10)} kg`} label={t('progress.chart_e1rm')} />
          ) : (
            <LineChart points={points} format={(v) => formatRecordValue(chart.metric, Math.round(v * 10) / 10, repsUnit)} label={t(`progress.chart_${chart.metric}`)} />
          )}
        </Card>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="font-semibold">{t('progress.history')}</h2>
        {history.length === 0 && <p className="text-muted">{t('progress.noHistory')}</p>}
        {history.map((h) => (
          <Link
            key={h.session_id}
            to={sessionLink(h.session_id)}
            className="rounded-2xl bg-card p-4 shadow-sm ring-1 ring-line/60 active:bg-brand-soft"
          >
            <p className="flex justify-between gap-3">
              <span className="truncate font-medium">{h.name}</span>
              <span className="shrink-0 text-sm text-muted">{formatShortDate(toISODate(new Date(h.started_at)))}</span>
            </p>
            <p className="mt-1 text-sm tabular-nums text-muted">
              {h.sets
                .map((s) => `${s.set_type === 'warmup' ? `${t('progress.warmupShort')} ` : ''}${describeLogged(s, exercise, repsUnit, true)}`)
                .join(' · ')}
            </p>
          </Link>
        ))}
      </section>
    </div>
  )
}
