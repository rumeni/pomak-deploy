import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { formatDecimal, getFormatLocale, toISODate } from '../../lib/format'
import { useBodyData } from '../progress/bodyData'
import { projectedBody, simulate } from '../progress/bodyModel'
import { Silhouette } from '../progress/Silhouette'
import { setSilhouette, useSilhouetteOn } from '../progress/silhouettePrefs'
import { normalizeGoal, useTargets } from '../target/api'
import { targetOn } from '../target/target'
import type { CoachService } from './pricing'
import { pctLabel, type CoachResults, type ResultGoal } from './resultsApi'

const kg = (value: number) => `${formatDecimal(Math.round(value * 10) / 10)} kg`

/**
 * On a coach's profile: how the viewer might look, from how this coach's clients with the same
 * goal (and, when there are enough, the same package) actually changed. The real spread, applied
 * to the viewer's own body as a percentage, for the length those results took; never a promise
 * typed by the coach and never extrapolated.
 */
export function CoachProjection({ coachName, results, services = [] }: { coachName: string; results?: CoachResults; services?: CoachService[] }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const on = useSilhouetteOn(me?.id)
  const body = useBodyData(on)
  const targets = useTargets(on)
  const all = results?.distributions ?? []
  const target = on ? targetOn(targets.data ?? [], toISODate(new Date())) : undefined
  const ownGoal = target?.inputs ? normalizeGoal(target.inputs.goal) : null
  const goals = [...new Set(all.map((d) => d.goal))] as ResultGoal[]
  const [picked, setPicked] = useState<ResultGoal | null>(null)
  const [service, setService] = useState<string | null>(null)
  const [span, setSpan] = useState<number | null>(null)
  if (!me) return null
  // A choice made earlier may no longer exist (e.g. a consent was withdrawn): fall back safely.
  const goal = picked && goals.includes(picked) ? picked : ownGoal && goals.includes(ownGoal) ? ownGoal : goals[0]

  if (!on) {
    return (
      <Card title={t('coachSpace.projection.title')}>
        <p className="text-sm">{t('coachSpace.projection.intro')}</p>
        <Button variant="secondary" className="mt-3 w-full" onClick={() => setSilhouette(me.id, true)}>{t('coachSpace.projection.show')}</Button>
        <p className="mt-2 text-xs text-muted">{t('body.introPrivacy')}</p>
      </Card>
    )
  }
  if (!all.length) {
    return (
      <Card title={t('coachSpace.projection.title')}>
        <p className="text-sm text-muted">{t('coachSpace.projection.notEnough', { name: coachName, count: results?.min_group ?? 10 })}</p>
      </Card>
    )
  }
  if (body.loading) return <Card title={t('coachSpace.projection.title')}><p className="text-sm text-muted">{t('common.loading')}</p></Card>
  if (body.error) {
    return (
      <Card title={t('coachSpace.projection.title')}>
        <Button variant="secondary" className="w-full" onClick={body.retry}>{t('common.retry')}</Button>
      </Card>
    )
  }
  // A coach-specific picture needs the measured body (neck, waist, hips), not the rough estimate.
  if (!body.now || body.missing.length > 0 || body.missingProfile.length > 0) {
    return (
      <Card title={t('coachSpace.projection.title')}>
        <p className="text-sm text-muted">{t('coachSpace.projection.missing')}</p>
        <Link to="/napredak/telo" className="mt-2 inline-block font-semibold text-brand-dark underline">{t('coachSpace.projection.complete')}</Link>
      </Card>
    )
  }

  // Lengths observed for this goal; the one with most results first.
  const spans = all.filter((d) => d.goal === goal && d.service === null).sort((a, b) => b.count - a.count)
  const length = spans.find((d) => d.weeks_min === span) ?? spans[0]
  const packages = all.filter((d) => d.goal === goal && d.service !== null && d.weeks_min === length?.weeks_min)
  const chosen = packages.find((d) => d.service === service) ?? length
  if (!chosen) return null
  const now = body.now
  const w = now.weightKg
  // The real outcomes, as a share of the viewer's weight; held to what the weekly limits allow.
  const fastest = simulate(w, -Infinity, chosen.weeks)
  const slowest = simulate(w, Infinity, chosen.weeks)
  const at = (pct: number) => Math.min(slowest, Math.max(fastest, w * (1 + pct / 100)))
  const [low, mid, high] = [at(chosen.low_pct), at(chosen.median_pct), at(chosen.high_pct)]
  const locale = getFormatLocale()
  const name = (id: string) => services.find((s) => s.id === id)?.name ?? t('coachSpace.projection.package')
  const chip = (active: boolean) => `min-h-10 shrink-0 rounded-full border px-3.5 text-sm font-semibold ${active ? 'border-brand bg-brand text-white' : 'border-line bg-card'}`

  return (
    <Card title={t('coachSpace.projection.title')}>
      {goals.length > 1 && (
        <div role="tablist" aria-label={t('coachSpace.projection.goal')} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2">
          {goals.map((g) => (
            <button key={g} type="button" role="tab" aria-selected={g === goal} onClick={() => { setPicked(g); setService(null) }} className={chip(g === goal)}>
              {t(`coachSpace.results.goal_${g}`)}
            </button>
          ))}
        </div>
      )}
      {spans.length > 1 && (
        <div role="tablist" aria-label={t('coachSpace.projection.length')} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2">
          {spans.map((d) => (
            <button key={d.weeks_min} type="button" role="tab" aria-selected={d === length} onClick={() => { setSpan(d.weeks_min); setService(null) }} className={chip(d === length)}>
              {t('coachSpace.results.lengthRange', { min: d.weeks_min, max: d.weeks_max })}
            </button>
          ))}
        </div>
      )}
      {packages.length > 0 && (
        <div role="tablist" aria-label={t('coachSpace.projection.package')} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-2">
          <button type="button" role="tab" aria-selected={chosen.service === null} onClick={() => setService(null)} className={chip(chosen.service === null)}>
            {t('coachSpace.projection.allPackages')}
          </button>
          {packages.map((d) => (
            <button key={d.service} type="button" role="tab" aria-selected={chosen.service === d.service} onClick={() => setService(d.service)} className={chip(chosen.service === d.service)}>
              {name(d.service!)}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <figure className="flex flex-col items-center">
          <Silhouette body={now} className="h-44 w-auto" />
          <figcaption className="mt-1 text-center text-sm"><span className="block font-semibold">{t('body.now')}</span><span className="block tabular-nums text-muted">{kg(w)}</span></figcaption>
        </figure>
        <figure className="flex flex-col items-center">
          <Silhouette body={projectedBody(now, mid, chosen.weeks, goal, body.experience)} tone="then" compare={now} className="h-44 w-auto" />
          <figcaption className="mt-1 text-center text-sm">
            <span className="block font-semibold">{t('body.inWeeks', { count: chosen.weeks })}</span>
            <span className="block tabular-nums text-muted">{t('body.range', { low: kg(Math.min(low, high)), high: kg(Math.max(low, high)) })}</span>
          </figcaption>
        </figure>
      </div>
      <p className="mt-3 text-sm">
        {t(chosen.service ? 'coachSpace.projection.basisPackage' : 'coachSpace.projection.basis', {
          count: chosen.count, goal: t(`coachSpace.results.goal_${goal}`).toLowerCase(), package: chosen.service ? name(chosen.service) : '',
          low: pctLabel(chosen.low_pct, locale), high: pctLabel(chosen.high_pct, locale), weeks: chosen.weeks,
        })}
      </p>
      {ownGoal && !goals.includes(ownGoal) && <p className="mt-2 text-xs text-muted">{t('coachSpace.projection.otherGoal')}</p>}
      <p className="mt-2 text-xs text-muted">{t('coachSpace.results.bias')} {t('coachSpace.projection.disclaimer')}</p>
    </Card>
  )
}
