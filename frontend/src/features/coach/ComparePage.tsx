import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { Button, Card, FormError, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { getCurrentUserId } from '../../lib/currentUser'
import { getFormatLocale } from '../../lib/format'
import { Avatar } from './Avatar'
import { AvailabilityBadge } from './AvailabilityBadge'
import { MAX_COMPARED, toggleCompared, useCompared, writeCompared } from './compareModel'
import { ratingLabel } from './discovery'
import { FavoriteButton } from './FavoriteButton'
import { coachPhotoPath } from './pictures'
import { comparableGroups, comparableKey, comparableText, priceText, startingText } from './pricing'
import { useCompare, type CompareRow } from './publicApi'
import { Stars } from './Stars'
import { currentPoint, type Point } from './geo'

/** Two or three coaches side by side: only what they wrote themselves, never a score of ours. */
export function ComparePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const userId = getCurrentUserId()
  const ids = useCompared(userId ?? undefined)
  const [near, setNear] = useState<Point | null>(null)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState(false)
  const compare = useCompare(ids, near)
  const locate = async () => {
    setLocating(true)
    setLocationError(false)
    try { const { lat, lon } = await currentPoint(undefined, true); setNear({ lat, lon }) }
    catch { setLocationError(true) }
    finally { setLocating(false) }
  }
  const rows = compare.data?.coaches ?? []

  // A coach who left the directory leaves the comparison too (the server already skipped him).
  useEffect(() => {
    if (!userId || !compare.data || !compare.data.missing) return
    writeCompared(userId, ids.filter((id) => compare.data.coaches.some((row) => row.coach.id === id)))
  }, [userId, compare.data, ids])

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('coachSpace.compare.title')} onBack={() => navigate(-1)} />
      <div className="mx-auto flex max-w-3xl flex-col gap-3 p-4">
        {ids.length >= 2 && <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" disabled={locating} onClick={() => void locate()}>{t(locating ? 'coachSpace.directory.locating' : 'coachSpace.discovery.locate')}</Button>
          {near && <Button variant="ghost" size="sm" onClick={() => { setNear(null); setLocationError(false) }}>{t('coachSpace.directory.clearNearby')}</Button>}
          {locationError && <p role="alert" className="text-sm text-muted">{t('coachSpace.directory.locationError')}</p>}
        </div>}
        {ids.length < 2 ? (
          <Card>
            <p className="text-base font-semibold">{t('coachSpace.compare.emptyTitle')}</p>
            <p className="mt-1 text-sm text-muted">{t('coachSpace.compare.emptyText', { max: MAX_COMPARED })}</p>
            <Button className="mt-3 w-full" onClick={() => navigate('/treneri')}>{t('coachSpace.directory.exploreCoaches')}</Button>
          </Card>
        ) : compare.isLoading ? (
          <div aria-busy="true" aria-label={t('common.loading')} className="grid gap-2" style={{ gridTemplateColumns: `repeat(${ids.length}, minmax(0, 1fr))` }}>
            {ids.map((id) => <div key={id} className="h-72 animate-pulse rounded-2xl bg-card motion-reduce:animate-none" />)}
          </div>
        ) : compare.isError && !compare.data ? (
          <Card><FormError message={errorMessage(compare.error)} />
            <Button variant="secondary" className="mt-2 w-full" onClick={() => void compare.refetch()}>{t('common.retry')}</Button>
          </Card>
        ) : (
          <>
            {compare.data?.missing ? <p className="rounded-xl bg-card p-3 text-sm">{t('coachSpace.compare.missing', { count: compare.data.missing })}</p> : null}
            <CompareTable rows={rows} onRemove={(id) => userId && toggleCompared(userId, id)} />
            <p className="text-xs text-muted">{t('coachSpace.compare.note')}</p>
          </>
        )}
      </div>
    </div>
  )
}

function CompareTable({ rows, onRemove }: { rows: CompareRow[]; onRemove: (id: string) => void }) {
  const { t } = useTranslation()
  const locale = getFormatLocale()
  const none = <span className="text-muted">{t('coachSpace.compare.notListed')}</span>
  const columns = { gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }

  const line = (label: string, cell: (row: CompareRow) => ReactNode, hint?: string) => (
    <section className="border-t border-line py-3" aria-label={label}>
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</h3>
      {hint && <p className="text-xs text-muted">{hint}</p>}
      <div className="mt-1.5 grid gap-2 text-sm" style={columns}>
        {rows.map((row) => <div key={row.coach.id} className="min-w-0 [overflow-wrap:anywhere]">{cell(row)}</div>)}
      </div>
    </section>
  )

  return (
    <div className="app-card !p-3">
      <div className="grid gap-2 pb-3" style={columns}>
        {rows.map(({ coach }) => (
          <div key={coach.id} className="flex min-w-0 flex-col items-center gap-1 text-center">
            <div className="relative">
              <Avatar name={coach.name || '?'} size="lg" photo={coachPhotoPath(coach)} />
            </div>
            <Link to={`/treneri/${coach.id}?src=compare`} className="line-clamp-2 text-sm font-bold underline-offset-2 hover:underline">{coach.name}</Link>
            <div className="flex items-center">
              <FavoriteButton coachId={coach.id} name={coach.name} favorite={!!coach.favorite} />
              <button type="button" onClick={() => onRemove(coach.id)} aria-label={t('coachSpace.compare.remove', { name: coach.name })}
                className="grid size-11 place-items-center rounded-full text-lg text-muted active:bg-line">×</button>
            </div>
          </div>
        ))}
      </div>
      {line(t('coachSpace.compare.availability'), ({ coach }) => <AvailabilityBadge coach={coach} />)}
      {line(t('coachSpace.compare.reviews'), ({ coach }) => coach.rating?.average != null ? (
        <span className="flex flex-wrap items-center gap-1"><Stars value={coach.rating.average} size={12} />
          <span className="font-semibold tabular-nums">{ratingLabel(coach.rating.average, locale)}</span>
          <span className="text-xs text-muted">({coach.rating.count})</span></span>
      ) : <span className="text-muted">{t('coachSpace.reviews.none')}</span>)}
      {line(t('coachSpace.compare.startingPrice'), ({ coach }) => {
        const text = startingText(coach.pricing, t, locale)
        return text ? <span className="font-bold tabular-nums">{text}</span> : none
      })}
      {comparableGroups(rows.map((r) => r.coach.pricing?.prices)).map((group) => (
        <div key={comparableKey(group)}>
          {line(`${t(`coachSpace.pricing.category_${group.category}`)} · ${t(`coachSpace.pricing.billing_${group.billing_period}`)}, ${group.currency}`, ({ coach }) => {
            const price = coach.pricing?.prices?.find((p) => comparableKey(p) === comparableKey(group))
            return price ? <span className="font-semibold tabular-nums">{comparableText(price, t, locale)}</span> : none
          })}
        </div>
      ))}
      {line(t('coachSpace.compare.services'), ({ services }) => services.length ? (
        <ul className="flex flex-col gap-1.5">
          {services.slice(0, 5).map((s) => (
            <li key={s.id}><span className="block font-medium">{s.name}</span>
              <span className="block text-xs text-muted tabular-nums">{priceText(s, t, locale)}</span></li>
          ))}
          {services.length > 5 && <li className="text-xs text-muted">{t('coachSpace.compare.more', { count: services.length - 5 })}</li>}
        </ul>
      ) : none)}
      {line(t('coachSpace.pricing.freeConsultation'), ({ services }) => !services.length ? none
        : services.some((s) => s.free_consultation) ? t('coachSpace.compare.yes') : t('coachSpace.compare.no'))}
      {line(t('coachSpace.compare.experience'), ({ coach }) => coach.years_experience != null ? t('coachSpace.card.years', { count: coach.years_experience }) : none)}
      {line(t('coachSpace.compare.workMode'), ({ coach }) => coach.work_mode ? t(`coachSpace.workMode.${coach.work_mode}`) : none)}
      {line(t('coachSpace.compare.place'), ({ coach }) => [coach.gym_name, coach.city].filter(Boolean).join(', ') || none)}
      {rows.some(({ coach }) => coach.distance_km != null) && line(t('coachSpace.directory.gpsLocation'), ({ coach }) => coach.distance_km != null ? t('coachSpace.directory.distance', { km: coach.distance_km.toLocaleString(locale, { maximumFractionDigits: 1 }) }) : none)}
      {line(t('coachSpace.profile.specialties'), ({ coach }) => coach.specialties.length ? (
        <span className="flex flex-wrap gap-1">{coach.specialties.map((s) => (
          <span key={s} className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-dark">{t(`coachSpace.specialty.${s}`)}</span>
        ))}</span>
      ) : none)}
      {line(t('coachSpace.profile.qualifications'), ({ coach }) => coach.qualifications
        ? <span className="line-clamp-6 whitespace-pre-wrap">{coach.qualifications}</span> : none, t('coachSpace.card.selfReported'))}
    </div>
  )
}

/** "Add to comparison" on a coach's profile (at most three; per account on this device). */
export function CompareToggle({ coachId, compact = false }: { coachId: string; compact?: boolean }) {
  const { t } = useTranslation()
  const userId = getCurrentUserId()
  const ids = useCompared(userId ?? undefined)
  if (!userId) return null
  const picked = ids.includes(coachId)
  const full = !picked && ids.length >= MAX_COMPARED
  return (
    <div className="flex flex-col gap-1">
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" className="flex-1" aria-pressed={picked} disabled={full} onClick={() => toggleCompared(userId, coachId)}>
          {picked ? `✓ ${t('coachSpace.compare.added')}` : t('coachSpace.compare.add')}
        </Button>
        {!compact && ids.length >= 2 && (
          <Link to="/treneri/uporedi" className="app-button flex min-h-10 flex-1 items-center justify-center rounded-xl border border-line bg-card px-3 text-sm font-semibold text-ink">
            {t('coachSpace.compare.open', { count: ids.length })}
          </Link>
        )}
      </div>
      {full && <p className="text-xs text-muted">{t('coachSpace.compare.full', { max: MAX_COMPARED })}</p>}
    </div>
  )
}

/** The way to the comparison from the coach list, once something is picked. */
export function CompareLink() {
  const { t } = useTranslation()
  const ids = useCompared(getCurrentUserId() ?? undefined)
  if (!ids.length) return null
  return (
    <Link to="/treneri/uporedi" className="inline-flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-line bg-card px-3.5 text-sm font-semibold text-ink">
      {t('coachSpace.compare.open', { count: ids.length })}
    </Link>
  )
}
