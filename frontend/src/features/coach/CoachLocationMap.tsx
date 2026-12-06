import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import type { Map as VectorMap } from 'maplibre-gl'

import { Avatar } from './Avatar'
import { mapScale, measuredRadiusZoom, project, publicPoint, type RadiusFit, type Point } from './geo'
import { RasterCoachLocationMap, type MapPin } from './RasterCoachLocationMap'
import { cameraPoint, singleNameField, vectorStyle, vectorZoom } from './vectorMap'
import { subscribeTheme } from '../../lib/theme'

export type { MapPin } from './RasterCoachLocationMap'
type Pixel = { x: number; y: number }
type View = { center: Point; zoom: number }
const styleFor = (dark: boolean) => vectorStyle(dark, import.meta.env.VITE_COACH_MAP_LIGHT_STYLE_URL, import.meta.env.VITE_COACH_MAP_DARK_STYLE_URL)
const isDark = () => document.documentElement.dataset.pomakMode === 'dark'
function LocateIcon() {
  return <svg aria-hidden width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>
}
const control = 'grid size-11 place-items-center rounded-full bg-card/95 text-ink shadow-lg ring-1 ring-line/70 backdrop-blur disabled:opacity-50'

type Props = {
  center: Point
  onCenterChange: (point: Point) => void
  onMovingChange?: (moving: boolean) => void
  pins?: MapPin[]
  userPoint?: Point | null
  searchPoint?: Point | null
  manualSearch?: boolean
  fitRequest?: RadiusFit | null
  onFitConsumed?: (request: RadiusFit) => void
  accuracyMeters?: number
  radiusKm?: number
  picker?: boolean
  initialZoom?: number
  onLocate?: () => void
  locating?: boolean
  onSearch?: (point: Point) => void
}

export function CoachLocationMap(props: Props) {
  const [fallback, setFallback] = useState<{ zoom: number } | null>(null)
  return fallback ? <RasterCoachLocationMap {...props} initialZoom={fallback.zoom} /> : <VectorCoachLocationMap {...props} onFallback={(view) => {
    if (view) props.onCenterChange(view.center)
    props.onMovingChange?.(false)
    setFallback({ zoom: view?.zoom ?? props.initialZoom ?? 7 })
  }} />
}

function VectorCoachLocationMap({ center, onCenterChange, onMovingChange, pins = [], userPoint, searchPoint = userPoint, manualSearch = false, accuracyMeters, radiusKm, fitRequest, onFitConsumed, picker = false, initialZoom = 7, onLocate, locating = false, onSearch, onFallback }: Props & { onFallback: (view?: View) => void }) {
  const { t } = useTranslation()
  const dark = useSyncExternalStore(subscribeTheme, isDark, () => false)
  const [view, setView] = useState<View>({ center, zoom: initialZoom })
  const [size, setSize] = useState({ width: 512, height: 384 })
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)
  const [selected, setSelected] = useState<string[] | null>(null)
  const [moving, setMoving] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const map = useRef<VectorMap | null>(null)
  const latest = useRef({ center, initialZoom, onCenterChange, onMovingChange, onFallback, dark })
  useLayoutEffect(() => {
    latest.current = { center, initialZoom, onCenterChange, onMovingChange, onFallback, dark }
  }, [center, initialZoom, onCenterChange, onMovingChange, onFallback, dark])
  const style = useRef<string | null>(null)

  useEffect(() => {
    const el = viewport.current
    if (!el) return
    let cancelled = false
    let instance: VectorMap | undefined
    let observer: ResizeObserver | undefined
    let frame = 0
    let fallbackRequested = false
    const fallbackToRaster = () => {
      if (cancelled || fallbackRequested) return
      fallbackRequested = true
      clearTimeout(startupTimeout)
      const p = instance?.getCenter()
      latest.current.onFallback(p && instance ? { center: cameraPoint(p.lng, p.lat), zoom: instance.getZoom() + 1 } : undefined)
    }
    // A stalled style/worker must never leave an unusable blank map indefinitely.
    const startupTimeout = setTimeout(fallbackToRaster, 12000)
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      if (width > 0 && height > 0) setSize(old => old.width === width && old.height === height ? old : { width, height })
      instance?.resize()
    }
    void Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]).then(([lib]) => {
      if (cancelled || fallbackRequested) return
      const start = latest.current
      style.current = styleFor(start.dark)
      const m = new lib.Map({
        container: el, style: style.current, center: [start.center.lon, start.center.lat],
        zoom: vectorZoom(start.initialZoom), minZoom: 2, maxZoom: 17,
        maxPitch: 0, dragRotate: false, pitchWithRotate: false,
        touchPitch: false, renderWorldCopies: true, attributionControl: { compact: true },
      })
      instance = m
      map.current = m
      m.touchZoomRotate.disableRotation()
      m.keyboard.disableRotation()
      const updateCamera = () => {
        const p = m.getCenter()
        setView({ center: cameraPoint(p.lng, p.lat), zoom: m.getZoom() + 1 })
      }
      m.on('move', () => {
        if (frame) return
        frame = requestAnimationFrame(() => { frame = 0; updateCamera() })
      })
      m.on('movestart', () => { if (cancelled || fallbackRequested) return; setMoving(true); latest.current.onMovingChange?.(true); setSelected(null) })
      m.on('moveend', () => {
        if (cancelled || fallbackRequested) return
        updateCamera()
        const p = m.getCenter()
        latest.current.onCenterChange(cameraPoint(p.lng, p.lat))
        setMoving(false)
        latest.current.onMovingChange?.(false)
      })
      // Simplify only labels combining both scripts; road shields and icons are untouched.
      m.on('style.load', () => {
        for (const layer of m.getStyle().layers ?? []) {
          if (layer.type !== 'symbol' || !singleNameField(layer.layout?.['text-field'])) continue
          m.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:latin'], ['get', 'name'], ['get', 'name:nonlatin'], ''])
        }
      })
      m.on('load', () => { clearTimeout(startupTimeout); setReady(true); setFailed(false); updateCamera() })
      m.on('webglcontextlost', fallbackToRaster)
      m.on('error', () => setFailed(true))
      m.on('idle', () => { if (m.isStyleLoaded()) setFailed(false) })
      measure()
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver(measure)
        observer.observe(el)
      }
    }).catch(fallbackToRaster)
    return () => {
      cancelled = true
      clearTimeout(startupTimeout)
      if (frame) cancelAnimationFrame(frame)
      observer?.disconnect()
      instance?.remove()
      map.current = null
    }
  }, [])

  useEffect(() => {
    const m = map.current
    if (!m) return
    const next = styleFor(dark)
    if (style.current !== next) {
      style.current = next
      m.setStyle(next)
    }
  }, [dark])

  useEffect(() => {
    const m = map.current
    if (!m) return
    const p = cameraPoint(m.getCenter().lng, m.getCenter().lat)
    if (Math.abs(p.lat - center.lat) > 0.000001 || Math.abs(p.lon - center.lon) > 0.000001) {
      m.jumpTo({ center: [center.lon, center.lat] })
    }
  }, [center.lat, center.lon])

  // Commands run only for a new fit request, not on every camera move.
  useEffect(() => {
    const m = map.current
    const el = viewport.current
    if (!ready || !m || !el || !fitRequest) return
    const zoom = vectorZoom(measuredRadiusZoom(fitRequest, el.getBoundingClientRect()))
    // Consume the command before animating so a later renderer switch cannot replay it.
    onFitConsumed?.(fitRequest)
    m.easeTo({ center: [fitRequest.point.lon, fitRequest.point.lat], zoom, duration: 300 })
  }, [ready, fitRequest, onFitConsumed])

  const searchCurrent = () => {
    const m = map.current
    if (!m || !ready || moving || locating || m.isMoving()) return
    const p = m.getCenter()
    onSearch?.(cameraPoint(p.lng, p.lat))
  }

  const changeZoom = (delta: number) => {
    const m = map.current
    if (m) m.easeTo({ zoom: Math.max(2, Math.min(17, m.getZoom() + delta)), duration: 250 })
  }
  const zoom = view.zoom
  const world = project(view.center, zoom)
  const top = world.y - size.height / 2
  const position = (p: Point) => {
    const projected = project(p, zoom)
    const span = 256 * 2 ** zoom
    return { x: size.width / 2 + ((projected.x - world.x + span / 2) % span + span) % span - span / 2, y: projected.y - top }
  }
  const visible = (p: Pixel) => p.x >= 0 && p.x <= size.width && p.y >= 0 && p.y <= size.height
  const groups = new Map<string, MapPin[]>()
  for (const pin of pins) {
    if (!publicPoint(pin.location.lat, pin.location.lon)) continue
    const pos = position(pin.location)
    if (!visible(pos)) continue
    const key = Math.floor(pos.x / 56) + ',' + Math.floor(pos.y / 56)
    groups.set(key, [...(groups.get(key) ?? []), pin])
  }
  const scale = mapScale(view.center, zoom)
  const active = selected ? pins.filter((pin) => selected.includes(pin.id)) : []
  const user = userPoint ? position(userPoint) : null
  const search = searchPoint ? position(searchPoint) : null
  const radiusPixels = searchPoint && radiusKm ? radiusKm * 256 * 2 ** zoom / (40075.017 * Math.cos(searchPoint.lat * Math.PI / 180)) : 0
  const accuracyPixels = userPoint && accuracyMeters ? Math.max(8, accuracyMeters / 1000 * 256 * 2 ** zoom / (40075.017 * Math.cos(userPoint.lat * Math.PI / 180))) : 0
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-card">
      <div role="region" aria-label={t('coachSpace.directory.map')} className="relative h-[min(68dvh,620px)] min-h-[340px] w-full overflow-hidden bg-surface">
        {/* MapLibre adds position:relative in its unlayered stylesheet. Keep the
            absolute positioning on a separate wrapper and give its canvas host
            explicit dimensions so the library cannot collapse the map height. */}
        <div className="absolute inset-0">
          <div ref={viewport} className="coach-vector-map" style={{ width: '100%', height: '100%' }} />
        </div>
        {!ready && !failed && <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center"><span className="size-7 animate-spin rounded-full border-2 border-brand border-t-transparent" /></div>}
        {search && radiusPixels > 0 && radiusPixels < Math.max(size.width, size.height) * 8 && <span aria-hidden
          data-search-radius={radiusKm} className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-dashed border-accent/90 bg-accent/[0.04]"
          style={{ left: search.x, top: search.y, width: radiusPixels * 2, height: radiusPixels * 2 }} />}
        {manualSearch && search && visible(search) && <span role="img" aria-label={t('coachSpace.directory.searchCenter')} className="pointer-events-none absolute z-10 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-accent shadow-sm" style={{ left: search.x, top: search.y }} />}
        {user && accuracyPixels > 0 && <span aria-hidden className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-blue-500/50 bg-blue-500/20" style={{ left: user.x, top: user.y, width: accuracyPixels * 2, height: accuracyPixels * 2 }} />}
        {user && visible(user) && <span role="img" aria-label={t(accuracyMeters ? 'coachSpace.directory.gpsLocation' : 'coachSpace.directory.searchCenter')} className="pointer-events-none absolute z-10 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-600 shadow" style={{ left: user.x, top: user.y }} />}
        {[...groups.entries()].map(([key, group]) => {
          const pos = position(group[0].location)
          const label = group.map((pin) => pin.label).join(', ')
          const isActive = group.some((pin) => selected?.includes(pin.id))
          return <button key={key} type="button" aria-label={label} aria-pressed={isActive} onClick={() => setSelected(isActive ? null : group.map((pin) => pin.id))}
            className={`absolute z-20 grid size-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-[3px] shadow-lg ${isActive ? 'border-brand bg-brand' : 'border-white bg-card'}`} style={{ left: pos.x, top: pos.y }}>
            {group.length === 1 ? <Avatar name={group[0].label} photo={group[0].photo} /> : <span className="grid size-10 place-items-center rounded-full bg-brand font-bold text-white">{group.length}</span>}
          </button>
        })}
        {picker && <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-full drop-shadow-md"><svg width="36" height="44" viewBox="0 0 36 44" fill="#2563eb" stroke="white" strokeWidth="2"><path d="M18 42C14 34 3 25 3 17a15 15 0 1 1 30 0c0 8-11 17-15 25Z"/><circle cx="18" cy="17" r="5" fill="white" stroke="none"/></svg></span>}
        {onSearch && <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-3"><button type="button" onClick={searchCurrent} disabled={locating || moving || !ready} className="pointer-events-auto flex min-h-11 items-center gap-2 rounded-full bg-card/95 px-4 text-xs font-bold text-ink shadow-lg ring-1 ring-line/70 backdrop-blur disabled:opacity-60"><svg aria-hidden className="size-4 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>{t('coachSpace.directory.searchHere')}</button></div>}
        <div className="absolute bottom-14 right-3 z-30 flex flex-col items-center gap-2">
          {onLocate && <button type="button" className={control} aria-label={t('coachSpace.directory.nearMe')} disabled={locating} onClick={onLocate}><LocateIcon /></button>}
          <div className="flex flex-col divide-y divide-line overflow-hidden rounded-full bg-card/95 text-ink shadow-lg ring-1 ring-line/70 backdrop-blur">
            <button type="button" aria-label={t('coachSpace.directory.zoomIn')} disabled={!ready || zoom >= 18} className="grid size-11 place-items-center text-xl disabled:opacity-40" onClick={() => changeZoom(1)}>+</button>
            <button type="button" aria-label={t('coachSpace.directory.zoomOut')} disabled={!ready || zoom <= 3} className="grid size-11 place-items-center text-xl disabled:opacity-40" onClick={() => changeZoom(-1)}>−</button>
          </div>
        </div>
        <div aria-hidden className="pointer-events-none absolute bottom-14 left-3 z-20 rounded-lg bg-card/95 px-2 py-1.5 text-center text-[10px] font-semibold text-ink shadow-sm ring-1 ring-line/50">
          <span>{scale.meters >= 1000 ? `${scale.meters / 1000} km` : `${scale.meters} m`}</span>
          <div className="h-1.5 border-x border-b-2 border-current" style={{ width: scale.pixels }} />
        </div>
      </div>
      {failed && <div role="status" className="flex items-center justify-between gap-2 px-3 py-2 text-xs text-muted"><span>{t('coachSpace.directory.tileError')}</span><button type="button" className="min-h-10 rounded-lg bg-surface px-3 font-semibold" onClick={() => {
        const m = map.current
        const p = m?.getCenter()
        onFallback(m && p ? { center: cameraPoint(p.lng, p.lat), zoom: m.getZoom() + 1 } : undefined)
      }}>{t('coachSpace.directory.map')} ↻</button></div>}
      {active.length > 0 && <div className="space-y-2 rounded-t-2xl border-t border-line bg-card p-3 shadow-sm">
        <div className="flex justify-between items-center"><p className="text-xs font-semibold text-muted">{t('coachSpace.directory.selectedCoaches')}</p><button type="button" aria-label={t('coachSpace.directory.closeMapSelection')} className="grid size-11 place-items-center rounded-full bg-surface text-xl" onClick={() => setSelected(null)}>×</button></div>
        {active.map((pin) => <Link key={pin.id} to={pin.href} aria-label={pin.label} className="flex items-center gap-3 rounded-xl bg-surface p-3">
          <Avatar name={pin.label} photo={pin.photo} /><span className="min-w-0 flex-1"><span className="block truncate font-bold">{pin.label}</span>{pin.detail && <span className="block truncate text-xs text-muted">{pin.detail}</span>}{pin.distance && <span className="block text-xs font-semibold text-brand-dark">{pin.distance}</span>}</span><span className="text-sm font-semibold text-brand-dark">{t('coachSpace.directory.viewProfile')} ›</span>
        </Link>)}
      </div>}
    </div>
  )
}
