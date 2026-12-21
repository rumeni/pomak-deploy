import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader, selectClass } from '../../components/ui'
import { BottomSheet } from '../../components/BottomSheet'
import { errorMessage } from '../../lib/api'
import { getCurrentUserId } from '../../lib/currentUser'
import { getFormatLocale } from '../../lib/format'
import { useDebounced } from '../../lib/useDebounced'
import type { Sharing } from './api'
import { Avatar } from './Avatar'
import { CoachCardView } from './CoachCardView'
import { CompareLink, CompareToggle } from './ComparePage'
import { CoachMatchSheet } from './CoachMatchSheet'
import { writeCompared } from './compareModel'
import { matchApplies, matchFilters, type MatchAnswers } from './matchModel'
import { ShareProfileButton } from './ShareProfile'
import { CoachDiscoveryMap, type DiscoveryPin, type MapFocus, type MapView } from './CoachDiscoveryMap'
import { PrivateReviewSection, ReviewsSection } from './CoachReviews'
import { SharingOptions } from './SharingOptions'
import {
  useCancelRequest, useDirectory, useDirectoryCoach, useSendRequest,
  type DirectoryCoach, type DirectoryFilters, type DirectorySort, type RequestBlock,
} from './directoryApi'
import { AvailabilityBadge } from './AvailabilityBadge'
import { availabilityOf } from './availabilityModel'
import { DirectoryFilterSheet } from './DirectoryFilterSheet'
import { FavoriteButton } from './FavoriteButton'
import { activeCount, advancedQuery, NO_ADVANCED, type AdvancedFilters } from './filterModel'
import { PriceList, PriceTag } from './PriceList'
import { ResultsSection } from './CoachResults'
import { priceText, startingLabel } from './pricing'
import { bboxParam, ratingLabel, referencePoint } from './discovery'
import { currentPoint, SERBIA, type LocationFix } from './geo'
import { coachPhotoPath } from './pictures'
import { Stars } from './Stars'

const NO_FILTERS: DirectoryFilters = { mode: '', specialty: '', q: '', sort: 'recommended' }
const SORTS: DirectorySort[] = ['recommended', 'distance', 'rating']
/** Neighbourhood scale: a few kilometres around the user. */
const GPS_ZOOM = 13
const SERBIA_ZOOM = 6

/**
 * "Find a coach": a list or a map. On the map the visible area decides which coaches are shown (pan
 * or pinch to search a smaller or larger area); there is no radius to pick. Distances are measured
 * from the user's location when known, else from the map center.
 */
export function FindCoachPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const view: 'list' | 'map' = params.get('view') === 'map' ? 'map' : 'list'
  const [filters, setFilters] = useState(NO_FILTERS)
  const set = (patch: Partial<DirectoryFilters>) => setFilters((f) => ({ ...f, ...patch }))
  const [advanced, setAdvanced] = useState<AdvancedFilters>(() => (params.get('omiljeni') ? { ...NO_ADVANCED, favorites: '1' } : NO_ADVANCED))
  const [sheetOpen, setSheetOpen] = useState(false)
  // "Pomozi mi da izaberem": opened from the Coach tab with ?izbor=1, or from the list.
  const [matchOpen, setMatchOpen] = useState(() => params.get('izbor') === '1')
  const [answers, setMatched] = useState<MatchAnswers | null>(null)
  const [gps, setGps] = useState<LocationFix | null>(null)
  const [locating, setLocating] = useState(false)
  const locatingRef = useRef(false)
  const [locationError, setLocationError] = useState<'denied' | 'unavailable' | 'imprecise' | null>(null)
  const [mapView, setMapView] = useState<MapView | null>(null)
  const settledView = useDebounced(mapView, 200)
  const [mapUnavailable, setMapUnavailable] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const [focus, setFocus] = useState<MapFocus | null>(null)
  const [initial] = useState(() => ({ center: SERBIA, zoom: SERBIA_ZOOM }))
  const autoLocated = useRef(false)
  const search = useDebounced(filters.q, 300)

  const showMap = view === 'map' && !mapUnavailable
  const reference = referencePoint(gps, showMap ? settledView?.center ?? null : null)
  // "Nearest" waits for a location; meanwhile the recommended order is shown.
  const baseSort = filters.sort === 'distance' && !reference ? 'recommended' : filters.sort
  // A price order (chosen in the filters) needs a price unit; without one the chosen pill applies.
  const sort = advanced.priceSort && advanced.price_unit ? advanced.priceSort : baseSort
  const query: DirectoryFilters = {
    ...filters, ...advancedQuery(advanced), q: search, sort,
    ...(reference ? { lat: reference.lat, lon: reference.lon } : {}),
    ...(showMap && settledView ? { bbox: bboxParam(settledView.bounds) } : {}),
  }
  const directory = useDirectory(query, !showMap || !!settledView)
  const rows = directory.data?.coaches ?? []
  const pins: DiscoveryPin[] = rows.flatMap((c) => c.location
    ? [{ id: c.id, name: c.name, photo: coachPhotoPath(c), location: c.location, rating: c.rating?.average ?? null,
        price: startingLabel(shownPricing(c), t, getFormatLocale()) }] : [])
  const chosen = selected ? rows.find((c) => c.id === selected) ?? null : null

  const locate = useCallback(async (fly: boolean) => {
    if (locatingRef.current) return
    locatingRef.current = true
    setLocating(true)
    setLocationError(null)
    try {
      const fix = await currentPoint(undefined, true)
      setGps(fix)
      if (fly) setFocus({ point: fix, zoom: GPS_ZOOM, key: Date.now() })
    } catch (error) {
      const reason = error instanceof Error ? error.message : ''
      setLocationError(reason === 'denied' ? 'denied' : reason === 'imprecise' ? 'imprecise' : 'unavailable')
    } finally {
      locatingRef.current = false
      setLocating(false)
    }
  }, [])
  // Opening the map shows the coaches around the user (asked once per visit; denying keeps the map usable).
  useEffect(() => {
    if (!showMap || autoLocated.current) return
    autoLocated.current = true
    void locate(true)
  }, [showMap, locate])

  const chooseSort = (next: DirectorySort) => {
    set({ sort: next })
    setAdvanced((a) => ({ ...a, priceSort: '' }))
    if (next === 'distance' && !gps && !showMap) void locate(false)
  }
  const setView = (next: 'list' | 'map') => {
    setSelected(null)
    setParams(next === 'map' ? { view: 'map' } : {}, { replace: true })
  }
  const advancedOn = activeCount(advanced)
  const filtered = !!(filters.mode || filters.specialty || filters.q || advancedOn)
  // The match holds only while the filters are exactly what the answers set; any manual change ends it.
  const matched = answers && matchApplies(answers, filters, advanced) ? answers : null
  const clearAll = () => { setFilters(NO_FILTERS); setAdvanced(NO_ADVANCED); setMatched(null) }
  const applyMatch = (answers: MatchAnswers) => {
    const next = matchFilters(answers)
    setFilters({ ...NO_FILTERS, ...next.filters })
    setAdvanced(next.advanced)
    setMatched(answers)
    setMatchOpen(false)
    if (next.filters.sort === 'distance' && !gps) void locate(false)
  }
  const compareTop = () => {
    const userId = getCurrentUserId()
    if (!userId || directory.isPlaceholderData || directory.isFetching) return
    writeCompared(userId, rows.slice(0, 3).map((c) => c.id))
    navigate('/treneri/uporedi')
  }

  return (
    <div className="flex min-h-full flex-col pb-6">
      <ScreenHeader title={t('coachSpace.directory.title')} onBack={() => navigate('/trener')}
        action={<Link to="/treneri/omiljeni" aria-label={t('coachSpace.favorites.title')} className="grid size-11 place-items-center rounded-full text-rose-500 active:bg-line">
          <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill="currentColor"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" /></svg>
        </Link>} />
      <div className="mx-auto flex w-full max-w-xl flex-col gap-2 px-3 py-2">
        <div className="flex items-center gap-2">
          <label className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl bg-card px-3 ring-1 ring-line">
            <svg aria-hidden className="size-5 shrink-0 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
            <span className="sr-only">{t('coachSpace.directory.search')}</span>
            <input type="search" value={filters.q} onChange={(e) => set({ q: e.target.value })} placeholder={t('coachSpace.directory.searchShort')} className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none" />
          </label>
          <div role="group" aria-label={t('coachSpace.discovery.viewLabel')} className="flex shrink-0 rounded-xl bg-card p-1 ring-1 ring-line">
            {(['list', 'map'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
                className={`min-h-9 rounded-lg px-3 text-sm font-semibold ${view === v ? 'bg-ink text-white' : 'text-muted'}`}>{t(`coachSpace.directory.${v}`)}</button>
            ))}
          </div>
        </div>
        {/* Nothing scrolls sideways and no label is cut: Filters keeps its own width and the order
            takes the rest of the row; the two lists sit side by side only when both labels fit,
            otherwise each takes a full row. */}
        <div className="flex gap-2">
          <button type="button" onClick={() => setSheetOpen(true)} aria-haspopup="dialog"
            className={`flex min-h-10 shrink-0 items-center justify-center gap-1.5 rounded-2xl px-4 text-sm font-semibold ring-1 ${advancedOn ? 'bg-ink text-white ring-ink' : 'bg-card text-ink ring-line'}`}>
            <svg aria-hidden viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M7 12h10M10 18h4" /></svg>
            <span>{t('coachSpace.filters.button')}</span>
            {advancedOn > 0 && <span className="grid min-w-5 place-items-center rounded-full bg-accent px-1 text-xs text-black">{advancedOn}</span>}
          </button>
          {/* The order the person asked for: "Nearest" stays chosen while the location is on its way,
              even though the list meanwhile comes in the recommended order (see baseSort). */}
          <select aria-label={t('coachSpace.discovery.sortLabel')} value={advanced.priceSort && advanced.price_unit ? advanced.priceSort : filters.sort}
            onChange={(e) => {
              const next = e.target.value
              if (next === 'price_asc' || next === 'price_desc') setAdvanced((a) => ({ ...a, priceSort: next }))
              else chooseSort(next as DirectorySort)
            }}
            className={`${selectClass} !min-h-10 min-w-0 flex-1 !text-sm`}>
            {SORTS.map((s) => <option key={s} value={s}>{t(`coachSpace.discovery.sort_${s}`)}</option>)}
            {/* Price order compares one unit and currency, so it is offered once the filters name a unit. */}
            {advanced.price_unit && <option value="price_asc">{t('coachSpace.filters.priceSortAsc')}</option>}
            {advanced.price_unit && <option value="price_desc">{t('coachSpace.filters.priceSortDesc')}</option>}
          </select>
        </div>
        <div className="flex flex-wrap gap-2">
          <select aria-label={t('coachSpace.directory.mode')} value={filters.mode} onChange={(e) => set({ mode: e.target.value as DirectoryFilters['mode'] })} className={`${selectClass} !min-h-10 !w-auto max-w-full flex-auto !text-sm`}>
            <option value="">{t('coachSpace.directory.anyMode')}</option>
            <option value="in_person">{t('coachSpace.workMode.in_person')}</option>
            <option value="online">{t('coachSpace.workMode.online')}</option>
          </select>
          <select aria-label={t('coachSpace.profile.specialties')} value={filters.specialty} onChange={(e) => set({ specialty: e.target.value as DirectoryFilters['specialty'] })} className={`${selectClass} !min-h-10 !w-auto max-w-full flex-auto !text-sm`}>
            <option value="">{t('coachSpace.directory.anySpecialty')}</option>
            {(directory.data?.specialties ?? []).map((s) => <option key={s} value={s}>{t(`coachSpace.specialty.${s}`)}</option>)}
          </select>
        </div>
        <CompareLink />
        {filters.sort === 'distance' && !reference && !locating &&<p className="px-1 text-xs text-muted">{t('coachSpace.discovery.distanceNeedsLocation')}</p>}
        {locationError && <p role="alert" className="px-1 text-xs text-danger">{t(`coachSpace.discovery.location_${locationError}`)}</p>}
        {mapUnavailable && view === 'map' && <p role="status" className="px-1 text-xs text-muted">{t('coachSpace.discovery.mapUnavailable')}</p>}
        {sort !== baseSort && advanced.price_unit && (
          <p className="px-1 text-xs text-muted">{t(`coachSpace.filters.sortedBy_${sort}`, { unit: t(`coachSpace.pricing.unit_${advanced.price_unit}`), currency: advanced.currency })}</p>
        )}
      </div>
      {matchOpen && <CoachMatchSheet initial={matched ?? undefined} onDone={applyMatch} onClose={() => setMatchOpen(false)} />}
      {sheetOpen && <DirectoryFilterSheet value={advanced} onClose={() => setSheetOpen(false)} onApply={(next) => { setAdvanced(next); setSheetOpen(false) }} />}

      {showMap ? (
        <div className="relative mx-3 h-[calc(100dvh-15.5rem)] min-h-[360px] overflow-hidden rounded-2xl ring-1 ring-line">
          <CoachDiscoveryMap pins={pins} user={gps} selectedId={selected} onSelect={setSelected} onViewChange={setMapView}
            focus={focus} initial={initial} onUnavailable={() => setMapUnavailable(true)} onLocate={() => void locate(true)} locating={locating} />
          {settledView && directory.isError && (
            <div className="absolute inset-x-2 top-2 z-30 rounded-xl border border-line bg-card p-3 shadow-lg">
              <FormError message={errorMessage(directory.error)} />
              <Button variant="secondary" className="mt-2 w-full" disabled={directory.isFetching} onClick={() => void directory.refetch()}>{t('common.retry')}</Button>
            </div>
          )}
          {settledView && directory.isFetching && !directory.isError && !chosen && (
            <p role="status" className="pointer-events-none absolute inset-x-0 top-3 z-10 mx-auto w-fit rounded-full bg-card/95 px-3 py-1.5 text-xs font-semibold shadow">{t('common.loading')}</p>
          )}
          {settledView && directory.data && !directory.isError && !directory.isFetching && !chosen && (
            <p role="status" className="pointer-events-none absolute inset-x-0 top-3 z-10 mx-auto w-fit max-w-[90%] rounded-full bg-card/95 px-3 py-1.5 text-center text-xs font-semibold shadow ring-1 ring-line/70">
              {pins.length ? t('coachSpace.discovery.inArea', { count: pins.length }) : t('coachSpace.discovery.emptyArea')}
              {directory.data.truncated ? ' · ' + t('coachSpace.discovery.truncated') : ''}
            </p>
          )}
          {chosen && <SelectedCoach coach={chosen} fromUser={!!gps} onClose={() => setSelected(null)} />}
        </div>
      ) : (
        <div className="mx-auto flex w-full max-w-xl flex-col gap-2 px-3">
          {!matched && !filtered && (
            <button type="button" onClick={() => setMatchOpen(true)} className="app-card flex items-center gap-3 !p-4 text-left active:bg-brand-soft">
              <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-full bg-accent text-xl font-bold text-white">?</span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{t('coachSpace.match.entry')}</span>
                <span className="block text-sm text-muted">{t('coachSpace.match.entryText')}</span>
              </span>
              <span aria-hidden className="text-muted">›</span>
            </button>
          )}
          {matched && (
            <Card>
              <p className="font-semibold">{t('coachSpace.match.resultTitle')}</p>
              <p className="mt-1 text-sm text-muted">{t('coachSpace.match.resultText')}</p>
              <div className="mt-3 flex flex-col gap-2">
                {/* Only the new, matched list: an older one may still be shown while it loads. */}
                {rows.length >= 2 && !directory.isPlaceholderData && !directory.isFetching && <Button onClick={compareTop}>{t('coachSpace.match.compareTop', { count: Math.min(3, rows.length) })}</Button>}
                <div className="flex gap-2">
                  <Button variant="secondary" size="sm" className="flex-1" onClick={() => setMatchOpen(true)}>{t('coachSpace.match.change')}</Button>
                  <Button variant="ghost" size="sm" className="flex-1" onClick={clearAll}>{t('coachSpace.match.reset')}</Button>
                </div>
              </div>
            </Card>
          )}
          {directory.isLoading && <p className="py-4 text-center text-muted">{t('common.loading')}</p>}
          {directory.isError && !directory.data && (
            <Card>
              <FormError message={errorMessage(directory.error)} />
              <Button variant="secondary" className="mt-3" onClick={() => void directory.refetch()}>{t('common.retry')}</Button>
            </Card>
          )}
          {directory.data?.coaches.length === 0 && (
            <Card className="text-center">
              <p className="font-semibold">{filtered ? t('coachSpace.directory.noMatch') : t('coachSpace.directory.empty')}</p>
              {advanced.favorites && !filters.q && advancedOn === 1 && <p className="mt-1 text-sm text-muted">{t('coachSpace.favorites.noneInDirectory')}</p>}
              {filtered && <Button variant="ghost" className="mt-2" onClick={clearAll}>{t('coachSpace.directory.clearFilters')}</Button>}
            </Card>
          )}
          <ul className="flex flex-col gap-2">{rows.map((coach) => <CoachRow key={coach.id} coach={coach} fromUser={!!gps} />)}</ul>
          <Link to="/trener" className="py-2 text-center text-sm font-semibold text-brand-dark underline">{t('coachSpace.directory.haveCode')}</Link>
        </div>
      )}
    </div>
  )
}

function RatingLine({ coach }: { coach: DirectoryCoach }) {
  const { t } = useTranslation()
  const average = coach.rating?.average
  if (average == null) return <span className="text-xs text-muted">{t('coachSpace.reviews.none')}</span>
  return (
    <span className="flex items-center gap-1.5 text-sm">
      <Stars value={average} size={14} /><span className="font-semibold tabular-nums">{ratingLabel(average, getFormatLocale())}</span>
      <span className="text-xs text-muted">({coach.rating!.count})</span>
    </span>
  )
}

function distanceText(coach: DirectoryCoach, fromUser: boolean, t: (key: string, o?: Record<string, unknown>) => string) {
  if (coach.distance_km === undefined) return null
  const km = coach.distance_km.toLocaleString(getFormatLocale(), { maximumFractionDigits: coach.distance_km < 10 ? 1 : 0 })
  return t(fromUser ? 'coachSpace.discovery.kmFromYou' : 'coachSpace.discovery.kmFromCenter', { km })
}

/** The coach tapped on the map: what matters to choose, and the way to the profile. */
function SelectedCoach({ coach, fromUser, onClose }: { coach: DirectoryCoach; fromUser: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const distance = distanceText(coach, fromUser, t)
  return (
    <section aria-label={coach.name} className="absolute inset-x-2 bottom-2 z-20 rounded-2xl border border-line bg-card p-3 shadow-2xl">
      <div className="flex items-start gap-3">
        <Avatar name={coach.name || '?'} size="lg" photo={coachPhotoPath(coach)} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-base font-bold">{coach.name}</p>
          <RatingLine coach={coach} />
          <PriceTag pricing={shownPricing(coach)} compact />
          <p className="text-xs text-muted">{[distance, coach.years_experience != null ? t('coachSpace.card.years', { count: coach.years_experience }) : null, coach.gym_name].filter(Boolean).join(' · ')}</p>
        </div>
        <FavoriteButton coachId={coach.id} name={coach.name} favorite={!!coach.favorite} />
        <button type="button" aria-label={t('coachSpace.discovery.close')} onClick={onClose} className="grid size-11 shrink-0 place-items-center rounded-full bg-surface text-xl">×</button>
      </div>
      {coach.specialties.length > 0 && <div className="mt-2 flex flex-wrap gap-1">{coach.specialties.slice(0, 3).map((s) => <span key={s} className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-semibold text-brand-dark">{t(`coachSpace.specialty.${s}`)}</span>)}</div>}
      <AvailabilityBadge coach={coach} className="mt-2" />
      <Link to={`/treneri/${coach.id}?src=map`} className="app-button mt-2 flex min-h-11 items-center justify-center rounded-xl bg-accent px-3 text-sm font-bold text-black">{t('coachSpace.discovery.viewProfile')} ›</Link>
    </section>
  )
}

/** The card shows the price the filter compared when there is one, else the coach's starting price. */
function shownPricing(coach: DirectoryCoach) {
  if (!coach.matched_price) return coach.pricing
  return { starting: coach.matched_price, on_request: false, free_consultation: !!coach.pricing?.free_consultation, services: coach.pricing?.services ?? 1 }
}

export function CoachRow({ coach, fromUser = false, source = 'list' }: { coach: DirectoryCoach; fromUser?: boolean; source?: 'list' | 'favorites' }) {
  const { t } = useTranslation()
  const place = [coach.gym_name, coach.city].filter(Boolean).join(', ')
  const distance = distanceText(coach, fromUser, t)
  return (
    <li className="relative">
      <Link to={`/treneri/${coach.id}?src=${source}`} className="app-card flex gap-3 !p-4 !pr-12 active:bg-brand-soft">
        <Avatar name={coach.name || '?'} size="lg" photo={coachPhotoPath(coach)} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-lg font-bold">{coach.name}</span>
          <RatingLine coach={coach} />
          <PriceTag pricing={shownPricing(coach)} />
          <span className="block text-sm text-muted">
            {[
              coach.years_experience != null ? t('coachSpace.card.years', { count: coach.years_experience }) : null,
              coach.work_mode ? t(`coachSpace.workMode.${coach.work_mode}`) : null,
            ].filter(Boolean).join(' · ')}
          </span>
          {place && <span className="block truncate text-sm">{place}</span>}
          {distance && <span className="block text-sm font-semibold text-brand-dark">{distance}</span>}
          {coach.specialties.length > 0 && (
            <span className="mt-2 flex flex-wrap gap-1.5">
              {coach.specialties.slice(0, 3).map((s) => (
                <span key={s} className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand-dark">{t(`coachSpace.specialty.${s}`)}</span>
              ))}
            </span>
          )}
          <AvailabilityBadge coach={coach} className="mt-2" />
        </span>
        <span className="self-center text-muted" aria-hidden>›</span>
      </Link>
      <FavoriteButton coachId={coach.id} name={coach.name} favorite={!!coach.favorite} className="absolute right-1.5 top-1.5" />
      <div className="px-2 pt-1"><CompareToggle coachId={coach.id} compact /></div>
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
      <Link to="/treneri?izbor=1" className="app-button flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-surface px-3 text-sm font-semibold text-ink">
        {t('coachSpace.match.entry')}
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
  const { id } = useParams()
  return <CoachPublicProfile key={id} id={id} />
}

const PROFILE_TABS = ['overview', 'prices', 'reviews'] as const

function CoachPublicProfile({ id }: { id: string | undefined }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [search] = useSearchParams()
  const page = useDirectoryCoach(id, search.get('src'))
  const send = useSendRequest()
  const cancel = useCancelRequest()
  const [message, setMessage] = useState('')
  const [sharing, setSharing] = useState<Sharing>(NO_SHARING)
  const [tab, setTab] = useState<(typeof PROFILE_TABS)[number]>('overview')
  const [asking, setAsking] = useState(false)
  const [selectedServiceId, setSelectedServiceId] = useState<string>()
  const closeRequest = useCallback(() => { if (!send.isPending) setAsking(false) }, [send.isPending])
  const back = () => navigate('/treneri')

  if (page.isLoading) return <LoadingScreen />
  if (!page.data || (page.error as { response?: { status?: number } } | null)?.response?.status === 404) {
    return (
      <>
        <ScreenHeader title={t('coachSpace.directory.title')} onBack={back} />
        <p className="p-6 text-center text-muted">{page.error ? errorMessage(page.error) : t('coachSpace.directory.gone')}</p>
        {id && <div className="mx-auto max-w-xl px-4 pb-6"><PrivateReviewSection coachId={id} /></div>}
      </>
    )
  }
  const { coach, request, blocked } = page.data
  const services = page.data.services ?? []
  const selectedService = services.find(service => service.id === selectedServiceId)
  const selectedPrice = selectedService ? priceText(selectedService, t, getFormatLocale()) : null
  // This is an expression of interest, not a booking or a price commitment.
  const serviceNote = selectedService ? t('coachSpace.profileTabs.interestedIn', { name: selectedService.name }) : ''
  const messageLimit = Math.max(0, 500 - (serviceNote ? serviceNote.length + 1 : 0))
  const waiting = request?.status === 'pending' ? request : null
  const dateOf = (iso: string) => new Date(iso).toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'long' })

  return (
    <div className="min-h-full pb-32">
      <ScreenHeader title={coach.name} onBack={back} action={
        <span className="flex items-center">
          <ShareProfileButton coachId={coach.id} name={coach.name} />
          <FavoriteButton coachId={coach.id} name={coach.name} favorite={!!coach.favorite} />
        </span>
      } />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <Card>
          <div className="flex items-center gap-3">
            <Avatar name={coach.name} size="lg" photo={coachPhotoPath(coach)} />
            <div className="min-w-0 flex-1">
              <p className="font-bold text-lg [overflow-wrap:anywhere]">{coach.name}</p>
              <p className="text-sm text-muted">{[
                coach.years_experience != null ? t('coachSpace.card.years', { count: coach.years_experience }) : null,
                coach.work_mode ? t(`coachSpace.workMode.${coach.work_mode}`) : null,
              ].filter(Boolean).join(' · ')}</p>
              <button type="button" className="mt-1 rounded-lg text-left focus-visible:outline focus-visible:outline-brand" onClick={() => setTab('reviews')} aria-label={t('coachSpace.profileTabs.openReviews')}><RatingLine coach={coach} /></button>
            </div>
          </div>
          <AvailabilityBadge coach={coach} withNote className="mt-3" />
          <div className="mt-3"><CompareToggle coachId={coach.id} /></div>
        </Card>
        <div role="group" aria-label={t('coachSpace.profileTabs.label')} className="grid grid-cols-3 gap-1 rounded-2xl border border-line bg-card p-1">
          {PROFILE_TABS.map(value => (
            <button key={value} type="button" aria-pressed={tab === value}
              onClick={() => setTab(value)}
              className={`min-h-11 rounded-xl px-1.5 py-2 text-xs font-semibold sm:text-sm ${tab === value ? 'bg-brand-soft text-brand-dark' : 'text-muted'}`}>
              {t(`coachSpace.profileTabs.${value}`)}
            </button>
          ))}
        </div>

        {waiting ? (
          <Card title={t('coachSpace.directory.sentTitle')}>
            <p className="text-sm">{t('coachSpace.directory.sentText', { date: dateOf(waiting.created_at) })}</p>
            {waiting.message && <p className="mt-2 whitespace-pre-wrap rounded-xl bg-surface p-3 text-sm">{waiting.message}</p>}
            <FormError message={cancel.error ? errorMessage(cancel.error) : null} />
            <Button variant="ghost" className="mt-2 text-danger" disabled={cancel.isPending}
              onClick={() => cancel.mutate(waiting.id, { onSuccess: () => { send.reset(); void page.refetch() } })}>
              {t('coachSpace.directory.cancel')}
            </Button>
          </Card>
        ) : blocked ? (
          <Card><p className="text-sm">{blockedText(blocked, t)}</p>
            {blocked === 'connected' && <Link to="/trener" className="mt-2 inline-block font-semibold text-brand-dark underline">{t('coachSpace.directory.toMyCoach')}</Link>}
          </Card>
        ) : null}
        <div hidden={tab !== 'overview'}>
          <Card>
            <CoachCardView coach={coach} hideIdentity />
            <p className="mt-3 text-xs text-muted">{t('coachSpace.directory.addressLater')}</p>
            {coach.pricing && <button type="button" onClick={() => setTab('prices')} className="mt-3 w-full rounded-xl border border-line p-3 text-left"><PriceTag pricing={coach.pricing} /></button>}
          </Card>
          {/* Results clients shared: what convinces most, so on the first tab. */}
          <div className="mt-3"><ResultsSection results={page.data.results} signedIn /></div>
        </div>
        <div hidden={tab !== 'prices'}>
          {services.length > 0 ? <PriceList services={services} selectedId={selectedService?.id} onSelect={!waiting && !blocked ? setSelectedServiceId : undefined} /> : (
            <Card title={t('coachSpace.pricing.title')}><p className="text-sm text-muted">{t('coachSpace.profileTabs.noPrices')}</p></Card>
          )}
        </div>
        <div hidden={tab !== 'reviews'}><ReviewsSection coachId={coach.id} /></div>
      </div>

      {!waiting && !blocked && (
        <>
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
            <div className="mx-auto flex max-w-xl flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1" aria-live="polite" data-testid="profile-price-summary">
                {selectedService ? <>
                  <p className="text-xs text-muted [overflow-wrap:anywhere]">{selectedService.name}</p>
                  <p className="font-bold tabular-nums [overflow-wrap:anywhere]">{selectedPrice}</p>
                </> : coach.pricing ? <PriceTag pricing={coach.pricing} compact /> : <p className="text-xs text-muted">{t('coachSpace.profileTabs.noPrices')}</p>}
              </div>
              <Button type="button" className="flex-1" disabled={send.isPending} onClick={() => { send.reset(); setAsking(true) }}>{t('coachSpace.profileTabs.start')}</Button>
            </div>
          </div>
          {asking && <BottomSheet label={t('coachSpace.directory.askTitle')} title={t('coachSpace.directory.askTitle')} kicker={coach.name} onClose={closeRequest}>
            <div className="mt-3">
            {availabilityOf(coach).status === 'waitlist' && (
              <p className="mb-3 rounded-xl bg-surface p-3 text-sm">{t('coachSpace.availability.waitlistRequest')}</p>
            )}
            {request?.status === 'declined' && (
              <p className="mb-3 rounded-xl bg-surface p-3 text-sm">{t('coachSpace.directory.declinedBefore')}</p>
            )}
            {selectedService && <div className="mb-3 rounded-xl border border-line bg-card p-3">
              <p className="text-xs text-muted">{t('coachSpace.profileTabs.selectedService')}</p>
              <p className="font-semibold [overflow-wrap:anywhere]">{selectedService.name}</p>
              <p className="text-sm">{selectedPrice}</p>
              <p className="mt-1 text-xs text-muted">{t('coachSpace.profileTabs.interestHint')}</p>
            </div>}
            <form className="flex flex-col gap-3" onSubmit={(e) => {
              e.preventDefault()
              if (send.isPending || message.trim().length > messageLimit) return
              const requestMessage = [serviceNote, message.trim()].filter(Boolean).join('\n')
              send.mutate({ coach_id: coach.id, message: requestMessage, ...sharing }, { onSuccess: () => { setAsking(false); setMessage(''); setSharing(NO_SHARING); setSelectedServiceId(undefined); void page.refetch() } })
            }}>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm font-medium">{t('coachSpace.directory.message')}</span>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  maxLength={messageLimit}
                  rows={4}
                  placeholder={t('coachSpace.directory.messagePlaceholder')}
                  className="app-input w-full rounded-2xl border border-line bg-card px-4 py-3 text-base outline-none focus:border-brand"
                />
              </label>
              <SharingOptions values={sharing} onChange={setSharing} />
              <FormError message={send.error ? errorMessage(send.error) : null} />
              <Button disabled={send.isPending || message.trim().length > messageLimit}>{send.isPending ? t('common.saving') : t('coachSpace.directory.send')}</Button>
              <p className="text-xs text-muted">{t('coachSpace.directory.sendHint')}</p>
            </form>
            </div>
          </BottomSheet>}
        </>
      )}
    </div>
  )
}

function blockedText(blocked: Exclude<RequestBlock, null>, t: (key: string) => string): string {
  return t(`coachSpace.directory.blocked_${blocked}`)
}
