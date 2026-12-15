import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { formatDecimal, getFormatLocale } from '../../lib/format'
import { useMeasurements } from '../progress/api'
import { atWeight, projectedRange, safeRate, type Sex } from '../progress/bodyModel'
import { Silhouette } from '../progress/Silhouette'
import { setSilhouette, useSilhouetteOn } from '../progress/silhouettePrefs'
import { resultChange, type CoachResults } from './resultsApi'

const WEEKS = [4, 8, 12, 16] as const

/**
 * On a coach's profile: how the viewer might look working with this coach. The pace is the real
 * average of the coach's clients who shared a result (at least five); never a promise typed by
 * the coach. Without enough results it says so and shows no projection.
 */
export function CoachProjection({ coachName, results }: { coachName: string; results?: CoachResults }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const on = useSilhouetteOn(me?.id)
  const weights = useMeasurements('weight')
  // The same body as on the "Kako izgledaš" screen: measured circumferences shape the outline.
  const waist = useMeasurements('waist')
  const hips = useMeasurements('hips')
  const chest = useMeasurements('chest')
  const latest = (rows: { value: string }[] | undefined) => (rows?.length ? Number(rows[0].value) : null)
  const [weeks, setWeeks] = useState<(typeof WEEKS)[number]>(12)
  if (!me) return null
  const summary = results?.summary ?? null

  if (!on) {
    return (
      <Card title={t('coachSpace.projection.title')}>
        <p className="text-sm">{t('coachSpace.projection.intro', { name: coachName })}</p>
        <Button variant="secondary" className="mt-3 w-full" onClick={() => setSilhouette(me.id, true)}>{t('coachSpace.projection.show')}</Button>
        <p className="mt-2 text-xs text-muted">{t('body.introPrivacy')}</p>
      </Card>
    )
  }

  const sex = me.profile.sex as Sex | ''
  const heightCm = me.profile.height_cm ? Number(me.profile.height_cm) : null
  const weightKg = weights.data?.length ? Number(weights.data[0].value) : null
  if (!sex || !heightCm || !weightKg) {
    return (
      <Card title={t('coachSpace.projection.title')}>
        <p className="text-sm text-muted">{t('coachSpace.projection.missing')}</p>
        <Link to="/napredak/telo" className="mt-2 inline-block font-semibold text-brand-dark underline">{t('coachSpace.projection.complete')}</Link>
      </Card>
    )
  }
  const body = { sex, heightCm, weightKg, waistCm: latest(waist.data), hipsCm: latest(hips.data), chestCm: latest(chest.data) }
  if (!summary) {
    return (
      <Card title={t('coachSpace.projection.title')}>
        <div className="flex items-center gap-4">
          <Silhouette body={body} className="h-28 w-auto shrink-0" />
          <p className="text-sm text-muted">{t('coachSpace.projection.notEnough', { name: coachName })}</p>
        </div>
      </Card>
    )
  }
  const rate = safeRate(Number(summary.change) / Math.max(1, summary.weeks), weightKg)
  const [low, high] = projectedRange(weightKg, rate, weeks)
  const kg = (value: number) => `${formatDecimal(Math.round(value * 10) / 10)} kg`

  return (
    <Card title={t('coachSpace.projection.title')}>
      <div role="tablist" aria-label={t('body.when')} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
        {WEEKS.map((w) => (
          <button key={w} type="button" role="tab" aria-selected={weeks === w} onClick={() => setWeeks(w)}
            className={`min-h-10 shrink-0 rounded-full border px-3.5 text-sm font-semibold ${weeks === w ? 'border-brand bg-brand text-white' : 'border-line bg-card'}`}>
            {t('body.weeks', { count: w })}
          </button>
        ))}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-3">
        <figure className="flex flex-col items-center">
          <Silhouette body={body} className="h-44 w-auto" />
          <figcaption className="mt-1 text-center text-sm"><span className="block font-semibold">{t('body.now')}</span><span className="block tabular-nums text-muted">{kg(weightKg)}</span></figcaption>
        </figure>
        <figure className="flex flex-col items-center">
          <Silhouette body={atWeight(body, (low + high) / 2)} tone="then" compare={body} className="h-44 w-auto" />
          <figcaption className="mt-1 text-center text-sm">
            <span className="block font-semibold">{t('body.inWeeks', { count: weeks })}</span>
            <span className="block tabular-nums text-muted">{low === high ? kg(low) : t('body.range', { low: kg(low), high: kg(high) })}</span>
          </figcaption>
        </figure>
      </div>
      <p className="mt-3 text-sm">
        {t('coachSpace.projection.basis', { count: summary.count, change: resultChange(summary.change, summary.unit, getFormatLocale()), weeks: summary.weeks })}
      </p>
      <p className="mt-2 text-xs text-muted">{t('coachSpace.projection.disclaimer')}</p>
    </Card>
  )
}
