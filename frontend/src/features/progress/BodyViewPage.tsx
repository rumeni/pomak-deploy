import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { formatDecimal, formatShortDate, parseDecimal, toISODate } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { normalizeGoal, useTargets } from '../target/api'
import { targetOn } from '../target/target'
import { useAddMeasurement, useGoals } from './api'
import { KIND_OF, useBodyData, type NeededMeasurement } from './bodyData'
import {
  composition, planRate, projectedBody, simulate, trendForecast, weightTrend, withComposition,
  type BodyInput, type GoalType,
} from './bodyModel'
import { Silhouette } from './Silhouette'
import { setSilhouette, useSilhouetteOn } from './silhouettePrefs'

const WEEKS = [4, 8, 12, 16] as const
type Tab = 'change' | 'ahead'

const kg = (value: number) => `${formatDecimal(Math.round(value * 10) / 10)} kg`

/** The person's body from their own measurements: how it changed and where it is heading. Opt-in. */
export function BodyViewPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { me } = useAuth()
  const on = useSilhouetteOn(me?.id)
  // Nothing is asked of the server before the person opts in.
  const data = useBodyData(on)
  const targets = useTargets(on)
  const goals = useGoals(on)
  const [tab, setTab] = useState<Tab>('change')
  const back = () => navigate('/napredak')

  if (!me) return null
  if (!on) {
    return (
      <div className="min-h-full pb-10">
        <ScreenHeader title={t('body.title')} onBack={back} />
        <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
          <Card>
            <p className="text-base font-semibold">{t('body.introTitle')}</p>
            <p className="mt-2 text-sm">{t('body.introText')}</p>
            <p className="mt-2 text-sm text-muted">{t('body.introPrivacy')}</p>
            <Button className="mt-4 w-full" onClick={() => setSilhouette(me.id, true)}>{t('body.show')}</Button>
            <Button variant="ghost" className="mt-2 w-full" onClick={back}>{t('body.notNow')}</Button>
          </Card>
        </div>
      </div>
    )
  }
  if (data.loading) return <LoadingScreen />

  const today = data.today
  const target = targetOn(targets.data ?? [], today) ?? null
  const goalWeight = (() => { const g = goals.data?.find((x) => x.kind === 'weight' && x.status === 'active'); return g ? Number(g.target_value) : null })()

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('body.title')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        {data.error ? (
          <Card>
            <FormError message={errorMessage(data.error)} />
            <Button variant="secondary" className="mt-2 w-full" onClick={data.retry}>{t('common.retry')}</Button>
          </Card>
        ) : data.missingProfile.length > 0 ? (
          <Card>
            <p className="font-semibold">{t('body.missingTitle')}</p>
            <ul className="mt-2 list-inside list-disc text-sm">{data.missingProfile.map((m) => <li key={m}>{t(`body.missing_${m}`)}</li>)}</ul>
            <Link to="/profil" className="mt-3 inline-block font-semibold text-brand-dark underline">{t('body.toProfile')}</Link>
          </Card>
        ) : data.missing.length > 0 || !data.now ? (
          <MeasureForm missing={data.missing} female={me.profile.sex === 'female'} />
        ) : (
          <>
            <CompositionCard body={data.now} />
            <div role="tablist" aria-label={t('body.title')} className="grid grid-cols-2 gap-1.5">
              {(['change', 'ahead'] as Tab[]).map((v) => (
                <button key={v} type="button" role="tab" aria-selected={tab === v} onClick={() => setTab(v)}
                  className={`min-h-10 rounded-full border text-sm font-semibold ${tab === v ? 'border-brand bg-brand text-white' : 'border-line bg-card'}`}>
                  {t(`body.tab_${v}`)}
                </button>
              ))}
            </div>
            {tab === 'change'
              ? <ChangeView now={data.now} days={data.weighDays} bodyOn={data.bodyOn} bodyMeasuredOn={data.bodyMeasuredOn} />
              : <AheadView now={data.now} weights={data.weights} today={today} experience={data.experience} goalWeight={goalWeight}
                target={target ? { kcal: target.kcal, tdee: target.explanation?.tdee ?? null, coach: target.mode === 'coach', goal: target.inputs ? normalizeGoal(target.inputs.goal) : null } : null} />}
            <Link to="/napredak/merenja" className="text-center text-sm font-semibold text-brand-dark underline">{t('body.updateMeasurements')}</Link>
          </>
        )}
        <p className="text-xs text-muted">{t('body.disclaimer')}</p>
        <Button variant="ghost" className="w-full" onClick={() => { setSilhouette(me.id, false); back() }}>{t('body.hide')}</Button>
      </div>
    </div>
  )
}

/** What the outline needs, entered right here, with how to measure. */
function MeasureForm({ missing, female }: { missing: NeededMeasurement[]; female: boolean }) {
  const { t } = useTranslation()
  const add = useAddMeasurement()
  const [values, setValues] = useState<Partial<Record<NeededMeasurement, string>>>({})
  // Keep each measurement's identity and date stable until the form is finished.
  const attempts = useRef<Partial<Record<NeededMeasurement, { id: string; measured_on: string }>>>({})
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const save = async () => {
    setError(null)
    const rows = missing.map((m) => ({ m, n: parseDecimal(values[m] ?? '') }))
    if (rows.some((r) => r.n === null)) return setError(t('body.measureAll'))
    setSaving(true)
    try {
      const today = toISODate(new Date())
      for (const { m, n } of rows) {
        const attempt = attempts.current[m] ??= { id: uuid(), measured_on: today }
        await add.mutateAsync({ ...attempt, kind: KIND_OF[m], value: String(n) })
      }
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setSaving(false)
    }
  }
  return (
    <Card>
      <p className="font-semibold">{t('body.measureTitle')}</p>
      <p className="mt-1 text-sm text-muted">{t(female ? 'body.measureWhyFemale' : 'body.measureWhy')}</p>
      <p className="mt-2 rounded-xl bg-surface p-3 text-xs">{t('body.measureStored')}</p>
      <div className="mt-3 flex flex-col gap-3">
        {missing.map((m) => (
          <label key={m} className="flex flex-col gap-1">
            <span className="text-sm font-semibold">{t(`body.measure_${m}`)} ({m === 'weight' ? 'kg' : 'cm'})</span>
            <span className="text-xs text-muted">{t(`body.how_${m}`)}</span>
            <input inputMode="decimal" value={values[m] ?? ''} onChange={(e) => setValues((v) => ({ ...v, [m]: e.target.value }))}
              className="min-h-12 rounded-xl border border-line bg-card px-4 text-base tabular-nums outline-none focus:border-brand" />
          </label>
        ))}
      </div>
      <FormError message={error} />
      <Button className="mt-3 w-full" disabled={saving} onClick={() => void save()}>{saving ? t('common.saving') : t('body.measureSave')}</Button>
    </Card>
  )
}

function CompositionCard({ body }: { body: BodyInput }) {
  const { t } = useTranslation()
  const c = composition(body)
  return (
    <Card>
      <div className="grid grid-cols-3 gap-2 text-center">
        <Stat label={t('body.fatPct')} value={`${formatDecimal(Math.round(c.fatPct))} %`} />
        <Stat label={t('body.fatKg')} value={kg(c.fatKg)} />
        <Stat label={t('body.leanKg')} value={kg(c.leanKg)} />
      </div>
      <p className="mt-2 text-xs text-muted">{t(c.method === 'navy' ? 'body.methodNavy' : 'body.methodBmi')}</p>
    </Card>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl bg-surface p-2">
      <p className="text-xs text-muted">{label}</p>
      <p className="font-display text-lg font-bold tabular-nums">{value}</p>
    </div>
  )
}

/** "How you changed": a slider over the days with a weight; the outline as measured then. */
function ChangeView({ now, days, bodyOn, bodyMeasuredOn }: {
  now: BodyInput
  days: string[]
  bodyOn: (day: string) => BodyInput | null
  bodyMeasuredOn: (day: string) => BodyInput | null
}) {
  const { t } = useTranslation()
  const [index, setIndex] = useState(0)
  if (days.length < 2) {
    return <Card><div className="flex items-center gap-4"><Silhouette body={now} className="h-40 w-auto shrink-0" /><p className="text-sm text-muted">{t('body.oneMeasurement')}</p></div></Card>
  }
  const at = Math.min(index, days.length - 1)
  const day = days[at]
  // Only a neck and waist (and hips) measured that very day count as that day's own composition;
  // otherwise the body then is worked back from today's: the weight difference, mostly fat. Marked "~".
  const exact = bodyMeasuredOn(day)
  const own = !!exact && composition(exact).method === 'navy'
  const weightThen = (exact ?? bodyOn(day) ?? now).weightKg
  const then = own ? exact! : withComposition(now, weightThen, composition(now).fatKg + 0.8 * (weightThen - now.weightKg))
  const thenFat = composition(then)
  const delta = now.weightKg - then.weightKg
  return (
    <Card>
      <div className="grid grid-cols-2 gap-3">
        <figure className="flex flex-col items-center">
          <Silhouette body={then} tone="then" compare={now} className="h-56 w-auto" />
          <figcaption className="mt-1 text-center text-sm">
            <span className="block font-semibold">{formatShortDate(day)}</span>
            <span className="block tabular-nums text-muted">{kg(then.weightKg)} · {own ? '' : '~'}{formatDecimal(Math.round(thenFat.fatPct))} %</span>
          </figcaption>
        </figure>
        <figure className="flex flex-col items-center">
          <Silhouette body={now} className="h-56 w-auto" />
          <figcaption className="mt-1 text-center text-sm">
            <span className="block font-semibold">{t('body.now')}</span>
            <span className="block tabular-nums text-muted">{kg(now.weightKg)}</span>
          </figcaption>
        </figure>
      </div>
      <input type="range" min={0} max={days.length - 1} value={at} onChange={(e) => setIndex(Number(e.target.value))}
        aria-label={t('body.pickDay')} className="mt-3 w-full accent-[var(--color-accent)]" />
      <p className="mt-1 text-center text-sm">
        {Math.abs(delta) < 0.05 ? t('body.sameWeight') : t('body.changedBy', { change: `${delta > 0 ? '+' : '−'}${kg(Math.abs(delta))}` })}
      </p>
      {!own && <p className="mt-1 text-center text-xs text-muted">{t('body.estimatedThen')}</p>}
    </Card>
  )
}

function AheadView({ now, weights, today, experience, goalWeight, target }: {
  now: BodyInput
  weights: { date: string; kg: number }[]
  today: string
  experience: 'beginner' | 'intermediate' | 'advanced'
  goalWeight: number | null
  target: { kcal: number; tdee: number | null; coach: boolean; goal: GoalType | null } | null
}) {
  const { t } = useTranslation()
  const [weeks, setWeeks] = useState<(typeof WEEKS)[number]>(12)
  const trend = weightTrend(weights, today)
  const rate = trend ? trend.slope : target ? planRate(target.kcal, target.tdee, now) : 0
  // Without a stated goal, only a clear trend says which way: 0,2 kg a week or more.
  const goal: GoalType = target?.goal ?? (rate <= -0.2 ? 'fat_loss' : rate >= 0.2 ? 'muscle_gain' : 'maintenance')
  const forecast = trend ? trendForecast(trend, weeks, goalWeight) : null
  const planned = !trend && target ? simulate(now.weightKg, rate, weeks, goalWeight) : null
  const middle = forecast?.mid ?? planned
  // Recomposition keeps the weight but still changes the shape.
  const shows = middle !== null && (forecast !== null || goal === 'recomposition' || Math.abs(middle - now.weightKg) >= 0.1)

  return (
    <>
      <div role="tablist" aria-label={t('body.when')} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {WEEKS.map((w) => (
          <button key={w} type="button" role="tab" aria-selected={weeks === w} onClick={() => setWeeks(w)}
            className={`min-h-10 shrink-0 rounded-full border px-3.5 text-sm font-semibold ${weeks === w ? 'border-brand bg-brand text-white' : 'border-line bg-card'}`}>
            {t('body.weeks', { count: w })}
          </button>
        ))}
      </div>
      <Card>
        <div className="grid grid-cols-2 gap-3">
          <figure className="flex flex-col items-center">
            <Silhouette body={now} className="h-56 w-auto" />
            <figcaption className="mt-1 text-center text-sm"><span className="block font-semibold">{t('body.now')}</span><span className="block tabular-nums text-muted">{kg(now.weightKg)}</span></figcaption>
          </figure>
          <figure className="flex flex-col items-center">
            {shows && middle !== null ? <Silhouette body={projectedBody(now, middle, weeks, goal, experience)} tone="then" compare={now} className="h-56 w-auto" />
              : <div aria-hidden className="h-56 w-full rounded-2xl border border-dashed border-line" />}
            <figcaption className="mt-1 text-center text-sm">
              <span className="block font-semibold">{t('body.inWeeks', { count: weeks })}</span>
              <span className="block tabular-nums text-muted">
                {forecast ? t('body.range', { low: kg(forecast.low), high: kg(forecast.high) })
                  : shows && planned !== null ? t('body.about', { value: kg(planned) }) : t('body.noDirection')}
              </span>
            </figcaption>
          </figure>
        </div>
      </Card>
      <Card>
        <p className="text-sm">
          {trend ? t('body.basis_trend', { days: trend.days, rate: `${trend.slope < 0 ? '−' : '+'}${kg(Math.abs(trend.slope))}` })
            : target ? t(target.coach ? 'body.basis_coach' : 'body.basis_plan', { kcal: formatDecimal(target.kcal), rate: `${rate < 0 ? '−' : '+'}${kg(Math.abs(rate))}` })
              : t('body.basis_none')}
        </p>
        {!trend && <p className="mt-2 text-xs text-muted">{t('body.trendNeeds')}</p>}
        {forecast && forecast.high - forecast.low > 6 && <p className="mt-2 text-xs text-muted">{t('body.wideRange')}</p>}
        {shows && <p className="mt-2 text-xs text-muted">{t('body.assumption', { text: t(`body.goal_${goal}`) })}</p>}
        {/* What actually enables a forecast: a calorie target now, or weighings over time. */}
        {!trend && !target && <Link to="/ishrana/cilj/novi" className="mt-2 inline-block font-semibold text-brand-dark underline">{t('body.setTarget')}</Link>}
      </Card>
    </>
  )
}
