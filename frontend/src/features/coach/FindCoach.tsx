import { useCallback, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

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
import { currentPoint, publicPoint, nearbyZoom, DEFAULT_RADIUS_KM, RADII, SERBIA, type LocationFix, type Point, type RadiusFit } from './geo'

const NO_FILTERS: DirectoryFilters = { city: '', mode: '', specialty: '', q: '' }

/** "Find a coach": listed coaches, those taking new clients first, with simple filters. */
export function FindCoachPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [filters, setFilters] = useState(NO_FILTERS)
  const directory = useDirectory(filters)
  const set = (patch: Partial<DirectoryFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const [params] = useSearchParams()
  const [map, setMap] = useState(() => params.get('view') === 'map')
  const [center, setCenter] = useState<Point>(SERBIA)
  const [mapZoom, setMapZoom] = useState(7)
  const [locating, setLocating] = useState(false)
  const locatingRef = useRef(false)
  const [locationError, setLocationError] = useState<'unavailable' | 'imprecise' | null>(null)
  const [gpsFix, setGpsFix] = useState<LocationFix | null>(null)
  const [searchSource, setSearchSource] = useState<'gps' | 'map' | null>(null)
  const [fitRequest, setFitRequest] = useState<RadiusFit | null>(null)
  const [cameraMoving, setCameraMoving] = useState(false)
  const movingRef = useRef(false)
  const updateMoving = useCallback((moving: boolean) => { movingRef.current = moving; setCameraMoving(moving) }, [])
  const consumeFit = useCallback((request: RadiusFit) => {
    setFitRequest(current => current === request ? null : current)
  }, [])
  const [resultsOpen, setResultsOpen] = useState(true)
  const [mapFiltersOpen, setMapFiltersOpen] = useState(false)
  const [radius, setRadius] = useState<number>(DEFAULT_RADIUS_KM)
  const origin = publicPoint(filters.lat, filters.lon)
  const cameraAnchor = searchSource === 'gps' && gpsFix ? gpsFix : origin
  const rows = directory.isPlaceholderData ? [] : (directory.data?.coaches ?? [])
  const pins = rows.flatMap((coach) => coach.location ? [{ id: coach.id, label: coach.name, location: coach.location, href: '/treneri/' + coach.id, photo: coachPhotoPath(coach), experience: coach.years_experience != null ? t('coachSpace.card.years', { count: coach.years_experience }) : undefined, mode: coach.work_mode ? t(`coachSpace.workMode.${coach.work_mode}`) : undefined, specialties: coach.specialties.map(s => t(`coachSpace.specialty.${s}`)), accepting: coach.accepting_clients, detail: [coach.gym_name, coach.city].filter(Boolean).join(', '), distance: coach.distance_km !== undefined ? t('coachSpace.directory.distance', { km: coach.distance_km.toLocaleString(getFormatLocale(), { maximumFractionDigits: 2 }) }) : undefined }] : [])
  const filtered = filters.city || filters.mode || filters.specialty || filters.q || origin
  const searchAt = (point: Point, km = radius, source: 'gps' | 'map' = 'map') => {
    const rounded = publicPoint(point.lat, point.lon)
    if (!rounded) return
    setSearchSource(source)
    setFilters((f) => ({
      ...f, lat: rounded.lat, lon: rounded.lon, radius_km: km,
      mode: f.mode === 'online' ? '' : f.mode,
    }))
  }
  const locate = async () => {
    if (locatingRef.current) return
    locatingRef.current = true
    setLocating(true)
    setLocationError(null)
    try {
      const point = await currentPoint(undefined, true)
      setGpsFix(point)
      updateMoving(false)
      const zoom = nearbyZoom(point, radius)
      if (!map) {
        setCenter(point)
        setMapZoom(zoom)
      }
      setFitRequest({ point, radiusKm: radius, zoom })
      setMapFiltersOpen(false)
      setMap(true)
      searchAt(point, radius, 'gps')
    } catch (error) {
      setLocationError(error instanceof Error && error.message === 'imprecise' ? 'imprecise' : 'unavailable')
    } finally {
      locatingRef.current = false
      setLocating(false)
    }
  }
  const showMap = () => {
    if (locatingRef.current) return
    updateMoving(false)
    if (!map) {
      const point = cameraAnchor ?? pins[0]?.location ?? SERBIA
      setFitRequest(null)
      setCenter(point)
      setMapZoom(origin ? nearbyZoom(point, radius) : pins.length === 1 ? 14 : 7)
      setMapFiltersOpen(false)
    }
    setMap(!map)
  }
  const fitArea = () => {
    if (cameraAnchor) setFitRequest({ point: cameraAnchor, radiusKm: radius })
  }
  const searchMap = (point: Point) => {
    const rounded = publicPoint(point.lat, point.lon)
    if (!rounded) return
    searchAt(rounded, radius, 'map')
    setFitRequest({ point: rounded, radiusKm: radius })
  }
  const changeRadius = (km: number) => {
    // Establish the first search anchor only after the live camera has settled.
    // Subsequent radius changes can reuse the committed anchor during animation.
    if (map && !cameraAnchor && movingRef.current) return
    setRadius(km)
    // A chip is a search action, not merely a future preference. Keep the
    // committed anchor until the user explicitly searches a different area.
    const point = cameraAnchor ?? (map ? center : null)
    if (!point) return
    const rounded = publicPoint(point.lat, point.lon)
    if (!rounded) return
    searchAt(point, km, searchSource ?? 'map')
    if (map) setFitRequest({ point: searchSource === 'gps' ? point : rounded, radiusKm: km })
  }
  const activeFilters = Number(Boolean(filters.city)) + Number(Boolean(filters.mode)) + Number(Boolean(filters.specialty))
  const clearNearby = () => {
    set({ lat: undefined, lon: undefined, radius_km: undefined })
    setGpsFix(null)
    setSearchSource(null)
    setFitRequest(null)
    setLocationError(null)
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('coachSpace.directory.title')} onBack={() => navigate('/trener')} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 px-3 py-3">
        {!map && <p className="text-sm text-muted">{t('coachSpace.directory.intro')}</p>}
        <div className="flex flex-col gap-1.5 rounded-2xl bg-card p-2 shadow-sm ring-1 ring-line/60">
          <div className="flex items-center gap-2">
            <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-surface px-3 ring-1 ring-line">
              <svg aria-hidden className="size-5 shrink-0 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
              <span className="sr-only">{t('coachSpace.directory.search')}</span>
              <input id="coach-search" type="search" value={filters.q} onChange={e => set({ q: e.target.value })} placeholder={t('coachSpace.directory.search')} className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none" />
            </label>
            <Button type="button" size="sm" variant="secondary" className="flex shrink-0 items-center gap-1.5 !min-h-11 !px-3" aria-expanded={mapFiltersOpen} aria-controls="coach-filter-panel" onClick={() => setMapFiltersOpen(!mapFiltersOpen)}>
              <svg aria-hidden className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M4 7h16M4 12h16M4 17h16"/><circle cx="9" cy="7" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="17" r="2" fill="currentColor"/></svg>
              <span>{t('coachSpace.directory.filtersShort')}</span>{activeFilters > 0 && <span className="grid size-5 place-items-center rounded-full bg-accent text-xs font-bold text-black">{activeFilters}</span>}
            </Button>
          </div>
          {mapFiltersOpen && <div id="coach-filter-panel" className="grid gap-2 rounded-xl border border-line p-3">
            <label className="grid gap-1 text-xs font-semibold text-muted">
              {t('coachSpace.profile.city')}
              <select value={filters.city} onChange={e => set({ city: e.target.value })} className={selectClass}>
                <option value="">{t('coachSpace.directory.anyCity')}</option>
                {directory.data?.cities.map(city => <option key={city} value={city}>{city}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-muted">
              {t('coachSpace.directory.mode')}
              <select value={filters.mode} disabled={locating} onChange={e => { if (e.target.value === 'online') { setGpsFix(null); setSearchSource(null); setFitRequest(null) } set({ mode: e.target.value as DirectoryFilters['mode'], ...(e.target.value === 'online' ? { lat: undefined, lon: undefined, radius_km: undefined } : {}) }) }} className={selectClass}>
                <option value="">{t('coachSpace.directory.anyMode')}</option>
                <option value="in_person">{t('coachSpace.workMode.in_person')}</option>
                <option value="online">{t('coachSpace.workMode.online')}</option>
              </select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-muted">
              {t('coachSpace.profile.specialties')}
              <select value={filters.specialty} onChange={e => set({ specialty: e.target.value as DirectoryFilters['specialty'] })} className={selectClass}>
                <option value="">{t('coachSpace.directory.anySpecialty')}</option>
                {directory.data?.specialties.map(s => <option key={s} value={s}>{t(`coachSpace.specialty.${s}`)}</option>)}
              </select>
            </label>
            <div className="flex items-center justify-between gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => set({ city: '', mode: '', specialty: '' })}>{t('coachSpace.directory.clearFilters')}</Button>
              <Button type="button" size="sm" variant="secondary" onClick={() => setMapFiltersOpen(false)}>{t('coachSpace.directory.showResults')}</Button>
            </div>
          </div>}
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="secondary" className="flex min-w-0 items-center justify-center gap-1.5 !min-h-11 !px-2 !text-sm" disabled={locating} onClick={() => void locate()}>
              <svg aria-hidden className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>{t(locating ? 'coachSpace.directory.locating' : 'coachSpace.directory.nearMe')}
            </Button>
            <Button type="button" variant="secondary" className="flex min-w-0 items-center justify-center gap-1.5 !min-h-11 !px-2 !text-sm" disabled={locating} onClick={showMap}>
              {map ? <svg aria-hidden className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16"/></svg> : <svg aria-hidden className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/></svg>}{t(map ? 'coachSpace.directory.list' : 'coachSpace.directory.map')}
            </Button>
          </div>
          {locationError && <p role="alert" className="px-1 text-sm text-danger">{t(locationError === 'imprecise' ? 'coachSpace.directory.locationImprecise' : 'coachSpace.directory.locationError')}</p>}
          {(origin || map) && <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1 px-1">
              <span id="coach-radius-label" className="text-xs font-semibold text-muted">{t('coachSpace.directory.radius')}</span>
              <div className="flex items-center gap-2">
                {origin && map && <button type="button" disabled={locating} onClick={fitArea} className="min-h-11 px-1 text-xs font-semibold text-brand-dark">{t('coachSpace.directory.fitArea')}</button>}
                {origin && <button type="button" disabled={locating} onClick={clearNearby} className="min-h-11 px-1 text-xs font-semibold text-muted">{t('coachSpace.directory.clearNearby')}</button>}
              </div>
            </div>
            <div role="group" aria-labelledby="coach-radius-label" className="grid grid-cols-5 gap-1 rounded-full bg-surface p-1 ring-1 ring-line/60">
              {RADII.map(km => <button key={km} type="button" disabled={locating || (map && !cameraAnchor && cameraMoving)} aria-pressed={radius === km} onClick={() => changeRadius(km)} className={`min-h-11 rounded-full px-1 text-xs font-bold tabular-nums transition-colors ${radius === km ? 'bg-accent text-black shadow-sm' : 'text-muted hover:bg-card'}`}>{km} km</button>)}
            </div>
          </div>}
          {origin && <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 px-1 text-xs font-medium text-muted" role="status">
            <span className="flex items-center gap-1.5"><span aria-hidden className={`size-2 rounded-full ${searchSource === 'gps' ? 'bg-blue-500' : 'bg-accent'}`} />{t(searchSource === 'gps' ? 'coachSpace.directory.aroundYou' : 'coachSpace.directory.selectedArea', { km: radius })}</span>
            {gpsFix && <span>{t('coachSpace.directory.gpsAccuracy', { meters: Math.ceil(gpsFix.accuracy) })}</span>}
          </div>}
          {origin && !map && <p className="text-xs text-muted">{t('coachSpace.directory.nearbyHint')}</p>}
        </div>
        {map && <section className="flex flex-col gap-2">
          <CoachLocationMap center={center} onCenterChange={setCenter} onMovingChange={updateMoving} onFitConsumed={consumeFit} pins={pins} userPoint={gpsFix} searchPoint={origin} manualSearch={searchSource === 'map'} accuracyMeters={gpsFix?.accuracy} radiusKm={filters.radius_km} fitRequest={fitRequest} initialZoom={mapZoom} onLocate={() => void locate()} locating={locating} onSearch={searchMap} />
          <div className="rounded-2xl bg-card px-3 py-1 ring-1 ring-line/60">
            <button type="button" aria-expanded={resultsOpen} onClick={() => setResultsOpen(v => !v)} className="flex min-h-11 w-full items-center justify-between gap-2 text-sm font-bold">
              <span>{t('coachSpace.directory.resultsCount', { count: rows.length })}</span>
              <span className="flex items-center gap-2 text-xs text-muted">{t('coachSpace.directory.mapCount', { count: pins.length })}<svg aria-hidden className={`size-4 transition-transform ${resultsOpen ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg></span>
            </button>
            {resultsOpen && <p className="pb-2 text-xs text-muted">{t('coachSpace.directory.mapHint')}{origin ? ' ' + t('coachSpace.directory.nearbyHint') : ''}</p>}
          </div>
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
            {filtered && <Button variant="ghost" className="mt-2" disabled={locating} onClick={() => { setFilters(NO_FILTERS); setGpsFix(null); setSearchSource(null); setFitRequest(null); setLocationError(null) }}>{t('coachSpace.directory.clearFilters')}</Button>}
          </Card>
        )}
        {(!map || resultsOpen) && <ul className="flex flex-col gap-2">
          {rows.map((coach) => <CoachRow key={coach.id} coach={coach} />)}
        </ul>}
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
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm leading-relaxed text-muted">{t('coachSpace.directory.discoveryHint')}</p>
      <Link to="/treneri" className="app-button flex min-h-12 w-full items-center justify-center gap-2 bg-accent px-4 font-bold text-black">
        <svg aria-hidden className="size-5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
        {t('coachSpace.directory.exploreCoaches')}
        <svg aria-hidden className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m9 18 6-6-6-6"/></svg>
      </Link>
      <Link to="/treneri?view=map" className="app-button flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-ink">
        <svg aria-hidden className="size-5 shrink-0 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/></svg>
        {t('coachSpace.directory.exploreMap')}
      </Link>
      {directory.isLoading ? <p className="text-sm text-muted">{t('common.loading')}</p>
        : directory.isError && !directory.data ? <FormError message={errorMessage(directory.error)} />
        : !coaches.length ? <p className="text-sm text-muted">{t('coachSpace.directory.emptyTab')}</p>
        : <ul className="flex flex-col gap-2">
            {coaches.slice(0, 3).map((coach) => <CoachRow key={coach.id} coach={coach} />)}
          </ul>}
    </div>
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
