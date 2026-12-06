import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader, selectClass } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { getFormatLocale } from '../../lib/format'
import type { Sharing } from './api'
import { Avatar } from './Avatar'
import { CoachCardView } from './CoachCardView'
import { SharingOptions } from './SharingOptions'
import {
  useCancelRequest, useDirectory, useDirectoryCoach, useSendRequest,
  type DirectoryCoach, type DirectoryFilters, type RequestBlock,
} from './directoryApi'
import { coachPhotoPath } from './pictures'
import { CoachLocationMap } from './CoachLocationMap'
import { currentPoint, publicPoint, radiusZoom, RADII, SERBIA, type LocationFix, type Point } from './geo'

const NO_FILTERS: DirectoryFilters = { city: '', mode: '', specialty: '', q: '' }

/** "Find a coach": listed coaches, those taking new clients first, with simple filters. */
export function FindCoachPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [filters, setFilters] = useState(NO_FILTERS)
  const directory = useDirectory(filters)
  const set = (patch: Partial<DirectoryFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const [map, setMap] = useState(false)
  const [center, setCenter] = useState<Point>(SERBIA)
  const [mapZoom, setMapZoom] = useState(7)
  const [mapVersion, setMapVersion] = useState(0)
  const [locating, setLocating] = useState(false)
  const [locationError, setLocationError] = useState<'unavailable' | 'imprecise' | null>(null)
  const [gpsFix, setGpsFix] = useState<LocationFix | null>(null)
  const [mapFiltersOpen, setMapFiltersOpen] = useState(false)
  const [radius, setRadius] = useState(10)
  const origin = publicPoint(filters.lat, filters.lon)
  const rows = directory.isPlaceholderData ? [] : (directory.data?.coaches ?? [])
  const pins = rows.flatMap((coach) => coach.location ? [{ id: coach.id, label: coach.name, location: coach.location, href: '/treneri/' + coach.id, photo: coachPhotoPath(coach), detail: [coach.gym_name, coach.city].filter(Boolean).join(', '), distance: coach.distance_km !== undefined ? t('coachSpace.directory.distance', { km: coach.distance_km.toLocaleString(getFormatLocale(), { maximumFractionDigits: 2 }) }) : undefined }] : [])
  const filtered = filters.city || filters.mode || filters.specialty || filters.q || origin
  const searchAt = (point: Point, km = radius) => {
    const rounded = publicPoint(point.lat, point.lon)
    if (!rounded) return
    setFilters((f) => ({
      ...f, lat: rounded.lat, lon: rounded.lon, radius_km: km,
      mode: f.mode === 'online' ? '' : f.mode,
    }))
  }
  const locate = async () => {
    setLocating(true)
    setLocationError(null)
    try {
      const point = await currentPoint()
      setGpsFix(point)
      setCenter(point)
      setMapZoom(radiusZoom(point, radius))
      setMapFiltersOpen(false)
      setMap(true)
      setMapVersion((v) => v + 1)
      searchAt(point)
    } catch (error) {
      setLocationError(error instanceof Error && error.message === 'imprecise' ? 'imprecise' : 'unavailable')
    } finally {
      setLocating(false)
    }
  }
  const showMap = () => {
    if (!map) {
      setCenter(origin ?? pins[0]?.location ?? SERBIA)
      setMapZoom(origin ? radiusZoom(origin, radius) : pins.length === 1 ? 13 : 7)
      setMapFiltersOpen(false)
    }
    setMap(!map)
  }
  const clearNearby = () => {
    set({ lat: undefined, lon: undefined, radius_km: undefined })
    setGpsFix(null)
    setLocationError(null)
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('coachSpace.directory.title')} onBack={() => navigate('/trener')} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-3 py-3">
        {!map && <p className="text-sm text-muted">{t('coachSpace.directory.intro')}</p>}
        <div className="flex flex-col gap-2 rounded-2xl bg-card p-2.5 shadow-sm ring-1 ring-line/60">
          {map && <Button type="button" size="sm" variant="ghost" className="flex items-center justify-between gap-2 !px-2" aria-expanded={mapFiltersOpen} onClick={() => setMapFiltersOpen(!mapFiltersOpen)}><span>{t('coachSpace.directory.filters')}{filters.city || filters.mode || filters.specialty || filters.q ? ' •' : ''}</span><span aria-hidden>{mapFiltersOpen ? '−' : '+'}</span></Button>}
          {(!map || mapFiltersOpen) && <>
          <label className="sr-only" htmlFor="coach-search">{t('coachSpace.directory.search')}</label>
          <input
            id="coach-search"
            type="search"
            value={filters.q}
            onChange={(e) => set({ q: e.target.value })}
            placeholder={t('coachSpace.directory.search')}
            className="app-input min-h-11 w-full rounded-xl border border-line bg-surface px-3 text-base outline-none focus:border-brand"
          />
          <div className="grid grid-cols-2 gap-2 [&>select]:min-w-0 [&>select]:w-full [&>select]:text-sm [&>select:last-child]:col-span-2 min-[520px]:grid-cols-3 min-[520px]:[&>select:last-child]:col-span-1">
            <select aria-label={t('coachSpace.profile.city')} value={filters.city} onChange={(e) => set({ city: e.target.value })} className={selectClass}>
              <option value="">{t('coachSpace.directory.anyCity')}</option>
              {directory.data?.cities.map((city) => <option key={city} value={city}>{city}</option>)}
            </select>
            <select aria-label={t('coachSpace.directory.mode')} value={filters.mode} disabled={locating} onChange={(e) => { if (e.target.value === 'online') setGpsFix(null); set({ mode: e.target.value as DirectoryFilters['mode'], ...(e.target.value === 'online' ? { lat: undefined, lon: undefined, radius_km: undefined } : {}) }) }} className={selectClass}>
              <option value="">{t('coachSpace.directory.anyMode')}</option>
              <option value="in_person">{t('coachSpace.workMode.in_person')}</option>
              <option value="online">{t('coachSpace.workMode.online')}</option>
            </select>
            <select aria-label={t('coachSpace.profile.specialties')} value={filters.specialty} onChange={(e) => set({ specialty: e.target.value as DirectoryFilters['specialty'] })} className={selectClass}>
              <option value="">{t('coachSpace.directory.anySpecialty')}</option>
              {directory.data?.specialties.map((s) => <option key={s} value={s}>{t(`coachSpace.specialty.${s}`)}</option>)}
            </select>
          </div>
          </>}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" className="flex min-w-0 items-center justify-center gap-2 !px-2" disabled={locating} onClick={() => void locate()}>{t(locating ? 'coachSpace.directory.locating' : 'coachSpace.directory.nearMe')}</Button>
            <Button type="button" variant="secondary" className="flex min-w-0 items-center justify-center gap-2 !px-2" onClick={showMap}>{map ? <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg> : <svg aria-hidden width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/></svg>}{t(map ? 'coachSpace.directory.list' : 'coachSpace.directory.map')}</Button>
          </div>
          {locationError && <p role="alert" className="text-sm text-danger">{t(locationError === 'imprecise' ? 'coachSpace.directory.locationImprecise' : 'coachSpace.directory.locationError')}</p>}
          {(origin || map) && <div className="flex flex-wrap items-center gap-2">
            <label className="flex flex-1 items-center gap-2 text-sm">
              {t('coachSpace.directory.radius')}
              <select className={selectClass} value={radius} disabled={locating} onChange={(e) => {
                const value = Number(e.target.value)
                setRadius(value)
                if (origin) {
                  set({ radius_km: value })
                  setCenter(origin)
                  setMapZoom(radiusZoom(origin, value))
                  setMapVersion(v => v + 1)
                }
              }}>
                {RADII.map((km) => <option key={km} value={km}>{km} km</option>)}
              </select>
            </label>
            {origin && <Button type="button" variant="ghost" disabled={locating} onClick={clearNearby}>{t('coachSpace.directory.clearNearby')}</Button>}
          </div>}
          {gpsFix && <p role="status" className="flex items-center gap-2 px-1 text-xs font-medium text-muted"><span aria-hidden className="size-2 rounded-full bg-blue-500" />{t('coachSpace.directory.gpsAccuracy', { meters: Math.ceil(gpsFix.accuracy) })}</p>}
          {origin && !map && <p className="text-xs text-muted">{t('coachSpace.directory.nearbyHint')}</p>}
        </div>
        {map && <section className="flex flex-col gap-2">
          <CoachLocationMap key={mapVersion} center={center} onCenterChange={setCenter} pins={pins} userPoint={gpsFix ?? origin} searchPoint={origin} accuracyMeters={gpsFix?.accuracy} radiusKm={filters.radius_km} initialZoom={mapZoom} onLocate={() => void locate()} locating={locating} onSearch={() => searchAt(center)} />
          <div className="flex items-start justify-between gap-3 px-1">
            <p className="text-xs text-muted">{t('coachSpace.directory.mapHint')}</p>
            <span className="shrink-0 text-xs font-semibold text-brand-dark">{t('coachSpace.directory.mapCount', { count: pins.length })}</span>
          </div>
          {origin && <p className="px-1 text-xs text-muted">{t('coachSpace.directory.nearbyHint')}</p>}
        </section>}

        {(directory.isLoading || directory.isPlaceholderData) && <p className="py-4 text-center text-muted">{t('common.loading')}</p>}
        {directory.isError && !directory.data && (
          <Card>
            <FormError message={errorMessage(directory.error)} />
            <Button variant="secondary" className="mt-3" onClick={() => void directory.refetch()}>{t('common.retry')}</Button>
          </Card>
        )}
        {!directory.isPlaceholderData && directory.data?.coaches.length === 0 && (
          <Card className="text-center">
            <p className="font-semibold">{filtered ? t('coachSpace.directory.noMatch') : t('coachSpace.directory.empty')}</p>
            {filtered && <Button variant="ghost" className="mt-2" disabled={locating} onClick={() => { setFilters(NO_FILTERS); setGpsFix(null); setLocationError(null) }}>{t('coachSpace.directory.clearFilters')}</Button>}
          </Card>
        )}
        <ul className="flex flex-col gap-2">
          {rows.map((coach) => <CoachRow key={coach.id} coach={coach} />)}
        </ul>
        <Link to="/trener" className="py-2 text-center text-sm font-semibold text-brand-dark underline">{t('coachSpace.directory.haveCode')}</Link>
      </div>
    </div>
  )
}

function CoachRow({ coach }: { coach: DirectoryCoach }) {
  const { t } = useTranslation()
  const place = [coach.gym_name, coach.city].filter(Boolean).join(', ')
  return (
    <li>
      <Link to={`/treneri/${coach.id}`} className="app-card flex gap-3 !p-4 active:bg-brand-soft">
        <Avatar name={coach.name || '?'} size="lg" photo={coachPhotoPath(coach)} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-bold">{coach.name}</span>
          <span className="block text-sm text-muted">
            {[
              coach.years_experience != null ? t('coachSpace.card.years', { count: coach.years_experience }) : null,
              coach.work_mode ? t(`coachSpace.workMode.${coach.work_mode}`) : null,
            ].filter(Boolean).join(' · ')}
          </span>
          {place && <span className="block truncate text-sm">{place}</span>}
          {coach.distance_km !== undefined && <span className="block text-sm font-semibold text-brand-dark">{t('coachSpace.directory.distance', { km: coach.distance_km.toLocaleString(getFormatLocale(), { maximumFractionDigits: 2 }) })}</span>}
          {coach.specialties.length > 0 && (
            <span className="mt-2 flex flex-wrap gap-1.5">
              {coach.specialties.slice(0, 3).map((s) => (
                <span key={s} className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-dark">{t(`coachSpace.specialty.${s}`)}</span>
              ))}
            </span>
          )}
          {!coach.accepting_clients && <span className="mt-2 block text-xs font-semibold text-muted">{t('coachSpace.directory.notAccepting')}</span>}
        </span>
        <span className="self-center text-muted" aria-hidden>›</span>
      </Link>
    </li>
  )
}

/** A few listed coaches for the Coach tab, with the way to all of them. */
export function CoachPreviewList() {
  const { t } = useTranslation()
  const directory = useDirectory(NO_FILTERS)
  const coaches = directory.data?.coaches ?? []
  if (directory.isLoading) return <p className="text-sm text-muted">{t('common.loading')}</p>
  if (directory.isError && !directory.data) return <FormError message={errorMessage(directory.error)} />
  if (!coaches.length) return <p className="text-sm text-muted">{t('coachSpace.directory.emptyTab')}</p>
  return (
    <>
      <ul className="flex flex-col gap-2">
        {coaches.slice(0, 3).map((coach) => <CoachRow key={coach.id} coach={coach} />)}
      </ul>
      <Link to="/treneri" className="app-button mt-3 inline-flex min-h-12 w-full items-center justify-center bg-brand px-5 font-semibold text-white">
        {t('coachSpace.directory.seeAll', { count: coaches.length })}
      </Link>
    </>
  )
}

const NO_SHARING: Sharing = { share_measurements: false, share_nutrition: false, share_readiness: false, coach_sets_nutrition: false }

/** A listed coach's public profile, and the request to work together. */
export function CoachPublicPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const navigate = useNavigate()
  const page = useDirectoryCoach(id)
  const send = useSendRequest()
  const cancel = useCancelRequest()
  const [message, setMessage] = useState('')
  const [sharing, setSharing] = useState<Sharing>(NO_SHARING)
  const back = () => navigate('/treneri')

  if (page.isLoading) return <LoadingScreen />
  if (!page.data) {
    return (
      <>
        <ScreenHeader title={t('coachSpace.directory.title')} onBack={back} />
        <p className="p-6 text-center text-muted">{page.error ? errorMessage(page.error) : t('coachSpace.directory.gone')}</p>
      </>
    )
  }
  const { coach, request, blocked } = page.data
  const waiting = request?.status === 'pending' ? request : null
  const dateOf = (iso: string) => new Date(iso).toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'long' })

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={coach.name} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <Card>
          <CoachCardView coach={coach} />
          <p className="mt-3 text-xs text-muted">{t('coachSpace.directory.addressLater')}</p>
        </Card>

        {waiting ? (
          <Card title={t('coachSpace.directory.sentTitle')}>
            <p className="text-sm">{t('coachSpace.directory.sentText', { date: dateOf(waiting.created_at) })}</p>
            {waiting.message && <p className="mt-2 whitespace-pre-wrap rounded-xl bg-surface p-3 text-sm">{waiting.message}</p>}
            <FormError message={cancel.error ? errorMessage(cancel.error) : null} />
            <Button variant="ghost" className="mt-2 text-danger" disabled={cancel.isPending}
              onClick={() => cancel.mutate(waiting.id, { onSuccess: () => void page.refetch() })}>
              {t('coachSpace.directory.cancel')}
            </Button>
          </Card>
        ) : blocked ? (
          <Card><p className="text-sm">{blockedText(blocked, t)}</p>
            {blocked === 'connected' && <Link to="/trener" className="mt-2 inline-block font-semibold text-brand-dark underline">{t('coachSpace.directory.toMyCoach')}</Link>}
          </Card>
        ) : (
          <Card title={t('coachSpace.directory.askTitle')}>
            {request?.status === 'declined' && (
              <p className="mb-3 rounded-xl bg-surface p-3 text-sm">{t('coachSpace.directory.declinedBefore')}</p>
            )}
            <form className="flex flex-col gap-3" onSubmit={(e) => {
              e.preventDefault()
              send.mutate({ coach_id: coach.id, message: message.trim(), ...sharing }, { onSuccess: () => void page.refetch() })
            }}>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">{t('coachSpace.directory.message')}</span>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={500}
                  rows={4}
                  placeholder={t('coachSpace.directory.messagePlaceholder')}
                  className="app-input w-full rounded-2xl border border-line bg-card px-4 py-3 text-base outline-none focus:border-brand"
                />
              </label>
              <SharingOptions values={sharing} onChange={setSharing} />
              <FormError message={send.error ? errorMessage(send.error) : null} />
              <Button disabled={send.isPending}>{send.isPending ? t('common.saving') : t('coachSpace.directory.send')}</Button>
              <p className="text-xs text-muted">{t('coachSpace.directory.sendHint')}</p>
            </form>
          </Card>
        )}
      </div>
    </div>
  )
}

function blockedText(blocked: Exclude<RequestBlock, null>, t: (key: string) => string): string {
  return t(`coachSpace.directory.blocked_${blocked}`)
}
