import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { Button, Card, LoadingScreen, ScreenHeader } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { formatDecimal, toISODate } from '../../lib/format'
import { useTargets } from '../target/api'
import { targetOn } from '../target/target'
import { useGoals, useMeasurements } from './api'
import { Silhouette } from './Silhouette'
import { ageOn, atWeight, projectedRange, weeklyRate, type BodyInput, type Sex } from './bodyModel'
import { setSilhouette, useSilhouetteOn } from './silhouettePrefs'

const WEEKS = [4, 8, 12, 16, 24] as const
type View = (typeof WEEKS)[number] | 'goal'

const latest = (rows: { value: string }[] | undefined) => (rows?.length ? Number(rows[0].value) : null)

/** The person's body now and where it is heading, from their own data. Opt-in. */
export function BodyViewPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { me } = useAuth()
  const on = useSilhouetteOn(me?.id)
  const weights = useMeasurements('weight')
  const waist = useMeasurements('waist')
  const hips = useMeasurements('hips')
  const chest = useMeasurements('chest')
  const targets = useTargets()
  const goals = useGoals()
  const [view, setView] = useState<View>(12)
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
  if (weights.isLoading || targets.isLoading) return <LoadingScreen />

  const sex = me.profile.sex as Sex | ''
  const heightCm = me.profile.height_cm ? Number(me.profile.height_cm) : null
  const weightKg = latest(weights.data)
  const missing = [!sex && 'sex', !heightCm && 'height', !weightKg && 'weight'].filter(Boolean) as string[]

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('body.title')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        {missing.length || !sex || !heightCm || !weightKg ? (
          <Card>
            <p className="font-semibold">{t('body.missingTitle')}</p>
            <ul className="mt-2 list-inside list-disc text-sm">{missing.map((m) => <li key={m}>{t(`body.missing_${m}`)}</li>)}</ul>
            <div className="mt-3 flex flex-col gap-2">
              {(missing.includes('sex') || missing.includes('height')) && <Link to="/profil" className="font-semibold text-brand-dark underline">{t('body.toProfile')}</Link>}
              {missing.includes('weight') && <Link to="/napredak" className="font-semibold text-brand-dark underline">{t('body.toWeight')}</Link>}
            </div>
          </Card>
        ) : (
          <Projection
            body={{ sex, heightCm, weightKg, waistCm: latest(waist.data), hipsCm: latest(hips.data), chestCm: latest(chest.data) }}
            ageYears={ageOn(me.profile.birth_date)}
            target={targetOn(targets.data ?? [], toISODate(new Date())) ?? null}
            goalWeightKg={(() => { const g = goals.data?.find((x) => x.kind === 'weight' && x.status === 'active'); return g ? Number(g.target_value) : null })()}
            view={view}
            onView={setView}
          />
        )}
        <p className="text-xs text-muted">{t('body.disclaimer')}</p>
        <Button variant="ghost" className="w-full" onClick={() => { setSilhouette(me.id, false); back() }}>{t('body.hide')}</Button>
      </div>
    </div>
  )
}

function Projection({ body, ageYears, target, goalWeightKg, view, onView }: {
  body: BodyInput
  ageYears: number | null
  target: { kcal: number; mode: 'app' | 'manual' | 'coach'; explanation: { tdee: number } | null } | null
  goalWeightKg: number | null
  view: View
  onView: (view: View) => void
}) {
  const { t } = useTranslation()
  const { rate, source } = weeklyRate({
    sex: body.sex, heightCm: body.heightCm, weightKg: body.weightKg, ageYears, goalWeightKg,
    plan: target ? { kcal: target.kcal, mode: target.mode, tdee: target.explanation?.tdee ?? null } : null,
  })
  const kg = (value: number) => `${formatDecimal(Math.round(value * 10) / 10)} kg`
  const showGoal = view === 'goal' && goalWeightKg
  const [low, high] = showGoal ? [goalWeightKg, goalWeightKg] : projectedRange(body.weightKg, rate, view as number, goalWeightKg)
  const middle = (low + high) / 2
  const changes = !!rate || showGoal
  const views: View[] = [...WEEKS, ...(goalWeightKg ? ['goal' as const] : [])]

  return (
    <>
      {(source !== 'none' || goalWeightKg) && (
        <div role="tablist" aria-label={t('body.when')} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
          {views.map((v) => (
            <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => onView(v)}
              className={`min-h-10 shrink-0 rounded-full border px-3.5 text-sm font-semibold ${view === v ? 'border-brand bg-brand text-white' : 'border-line bg-card'}`}>
              {v === 'goal' ? t('body.goal') : t('body.weeks', { count: v })}
            </button>
          ))}
        </div>
      )}
      <Card>
        <div className="grid grid-cols-2 gap-3">
          <figure className="flex flex-col items-center">
            <Silhouette body={body} className="h-64 w-auto" />
            <figcaption className="mt-2 text-center text-sm">
              <span className="block font-semibold">{t('body.now')}</span>
              <span className="block tabular-nums text-muted">{kg(body.weightKg)}</span>
            </figcaption>
          </figure>
          <figure className="flex flex-col items-center">
            {changes ? <Silhouette body={atWeight(body, middle)} tone="then" compare={body} className="h-64 w-auto" />
              : <div aria-hidden className="h-64 w-full rounded-2xl border border-dashed border-line" />}
            <figcaption className="mt-2 text-center text-sm">
              <span className="block font-semibold">{showGoal ? t('body.goal') : t('body.inWeeks', { count: view as number })}</span>
              <span className="block tabular-nums text-muted">
                {!changes ? t('body.noDirection') : low === high ? kg(low) : t('body.range', { low: kg(low), high: kg(high) })}
              </span>
            </figcaption>
          </figure>
        </div>
      </Card>
      <Card>
        <p className="text-sm">
          {source === 'coach_plan' ? t('body.source_coach', { kcal: formatDecimal(target!.kcal), rate: kg(Math.abs(rate)) })
            : source === 'plan' ? t('body.source_plan', { kcal: formatDecimal(target!.kcal), rate: kg(Math.abs(rate)) })
              : source === 'goal' ? t('body.source_goal')
                : t('body.source_none')}
        </p>
        {rate < 0 && source !== 'goal' && Math.abs(rate) >= body.weightKg * 0.0099 && <p className="mt-2 text-xs text-muted">{t('body.capped')}</p>}
        {source === 'none' && <Link to="/napredak/ciljevi/novi" className="mt-2 inline-block font-semibold text-brand-dark underline">{t('body.setGoal')}</Link>}
      </Card>
    </>
  )
}
