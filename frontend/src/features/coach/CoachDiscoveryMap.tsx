import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import type { Map as VectorMap, Marker } from 'maplibre-gl'

import { getFormatLocale } from '../../lib/format'
import { subscribeTheme } from '../../lib/theme'
import { Avatar } from './Avatar'
import { clusterPins, ratingLabel, type Bounds } from './discovery'
import type { LocationFix, Point } from './geo'
import { cameraPoint, singleNameField, vectorStyle } from './vectorMap'

/** `price`: the coach's starting price as shown ("Individualni trening · od 2.000 RSD / trening"), or null. */
export type DiscoveryPin = { id: string; name: string; photo: string | null; location: Point; rating: number | null; price?: string | null }
export type MapView = { bounds: Bounds; center: Point; zoom: number }
export type MapFocus = { point: Point; zoom: number; key: number }

type Props = {
  pins: DiscoveryPin[]
  user: LocationFix | null
  selectedId: string | null
  onSelect: (id: string | null) => void
  /** After every pan or zoom has settled: the visible area decides which coaches are shown. */
  onViewChange: (view: MapView) => void
  /** Fly the camera there (a new `key` each time). */
  focus: MapFocus | null
  initial: { center: Point; zoom: number }
  /** WebGL or the map library is not available: the page shows the list instead. */
  onUnavailable: () => void
  onLocate: () => void
  locating: boolean
}

type Placed = { key: string; el: HTMLElement; ids: string[] }
const styleFor = (dark: boolean) => vectorStyle(dark, import.meta.env.VITE_COACH_MAP_LIGHT_STYLE_URL, import.meta.env.VITE_COACH_MAP_DARK_STYLE_URL)
const isDark = () => document.documentElement.dataset.pomakMode === 'dark'
const control = 'grid size-11 place-items-center rounded-full bg-card/95 text-ink shadow-lg ring-1 ring-line/70 backdrop-blur disabled:opacity-50'

/** Coach discovery map (MapLibre): native markers that move with the map, clustered once a move settles. */
export function CoachDiscoveryMap({ pins, user, selectedId, onSelect, onViewChange, focus, initial, onUnavailable, onLocate, locating }: Props) {
  const { t } = useTranslation()
  const dark = useSyncExternalStore(subscribeTheme, isDark, () => false)
  const container = useRef<HTMLDivElement>(null)
  const map = useRef<VectorMap | null>(null)
  const lib = useRef<typeof import('maplibre-gl') | null>(null)
  const markers = useRef(new Map<string, { marker: Marker; el: HTMLElement }>())
  const userMarker = useRef<Marker | null>(null)
  const [placed, setPlaced] = useState<Placed[]>([])
  const [ready, setReady] = useState(false)
  const [zoom, setZoom] = useState(initial.zoom)
  const [openCluster, setOpenCluster] = useState<string | null>(null)
  const latest = useRef({ pins, onSelect, onViewChange, onUnavailable, initial, dark })
  useLayoutEffect(() => { latest.current = { pins, onSelect, onViewChange, onUnavailable, initial, dark } })

  /** Place one marker per screen cluster; existing markers are reused, so nothing flickers. */
  const recluster = useCallback(() => {
    const m = map.current
    const maplibre = lib.current
    if (!m || !maplibre) return
    const canvas = m.getContainer().getBoundingClientRect()
    const byId = new Map(latest.current.pins.map((pin) => [pin.id, pin]))
    const onScreen = latest.current.pins.flatMap((pin) => {
      const p = m.project([pin.location.lon, pin.location.lat])
      return p.x >= -40 && p.y >= -40 && p.x <= canvas.width + 40 && p.y <= canvas.height + 40 ? [{ id: pin.id, x: p.x, y: p.y }] : []
    })
    const next: Placed[] = []
    const keep = new Set<string>()
    for (const cluster of clusterPins(onScreen)) {
      const ids = [...cluster.ids].sort()
      const key = ids.join('|')
      keep.add(key)
      const at = ids.length === 1 ? byId.get(ids[0])!.location : cameraPoint(m.unproject([cluster.x, cluster.y]).lng, m.unproject([cluster.x, cluster.y]).lat)
      let entry = markers.current.get(key)
      if (!entry) {
        const el = document.createElement('div')
        entry = { el, marker: new maplibre.Marker({ element: el, anchor: 'center' }) }
        markers.current.set(key, entry)
        entry.marker.setLngLat([at.lon, at.lat]).addTo(m)
      } else {
        entry.marker.setLngLat([at.lon, at.lat])
      }
      next.push({ key, el: entry.el, ids })
    }
    for (const [key, entry] of markers.current) {
      if (!keep.has(key)) { entry.marker.remove(); markers.current.delete(key) }
    }
    setPlaced(next)
  }, [])

  useEffect(() => {
    const el = container.current
    if (!el) return
    let cancelled = false
    let instance: VectorMap | undefined
    const markerStore = markers.current
    const unavailable = () => { if (!cancelled) latest.current.onUnavailable() }
    // A stalled style or worker must never leave a blank map: show the list instead.
    const startup = setTimeout(unavailable, 12000)
    const emit = () => {
      if (!instance) return
      const b = instance.getBounds()
      const c = instance.getCenter()
      setZoom(instance.getZoom())
      latest.current.onViewChange({
        bounds: { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() },
        center: cameraPoint(c.lng, c.lat), zoom: instance.getZoom(),
      })
    }
    void Promise.all([import('maplibre-gl'), import('maplibre-gl/dist/maplibre-gl.css')]).then(([maplibre]) => {
      if (cancelled) return
      lib.current = maplibre
      const start = latest.current
      const m = new maplibre.Map({
        container: el, style: styleFor(start.dark), center: [start.initial.center.lon, start.initial.center.lat],
        zoom: start.initial.zoom, minZoom: 3, maxZoom: 17, maxPitch: 0, dragRotate: false, pitchWithRotate: false,
        touchPitch: false, attributionControl: { compact: true },
      })
      instance = m
      map.current = m
      m.touchZoomRotate.disableRotation()
      m.keyboard.disableRotation()
      m.on('style.load', () => {
        // Only labels combining Latin and Cyrillic names become one Latin name.
        for (const layer of m.getStyle().layers ?? []) {
          if (layer.type !== 'symbol' || !singleNameField(layer.layout?.['text-field'])) continue
          m.setLayoutProperty(layer.id, 'text-field', ['coalesce', ['get', 'name:latin'], ['get', 'name'], ['get', 'name:nonlatin'], ''])
        }
      })
      m.on('load', () => { clearTimeout(startup); setReady(true); recluster(); emit() })
      m.on('moveend', () => { recluster(); emit() })
      m.on('movestart', () => setOpenCluster(null))
      m.on('click', () => { setOpenCluster(null); latest.current.onSelect(null) })
      m.on('webglcontextlost', unavailable)
    }).catch(unavailable)
    return () => {
      cancelled = true
      clearTimeout(startup)
      for (const entry of markerStore.values()) entry.marker.remove()
      markerStore.clear()
      userMarker.current?.remove()
      userMarker.current = null
      instance?.remove()
      map.current = null
    }
  }, [recluster])

  // New results: place them without waiting for the next move.
  useEffect(() => { if (ready) recluster() }, [pins, ready, recluster])

  useEffect(() => {
    const m = map.current
    if (m && ready) m.setStyle(styleFor(dark))
  }, [dark, ready])

  useEffect(() => {
    const m = map.current
    const maplibre = lib.current
    if (!m || !maplibre || !ready) return
    if (!user) { userMarker.current?.remove(); userMarker.current = null; return }
    if (!userMarker.current) {
      const dot = document.createElement('div')
      dot.className = 'size-4 rounded-full border-2 border-white bg-blue-600 shadow-[0_0_0_6px_rgba(37,99,235,0.25)]'
      dot.setAttribute('role', 'img')
      dot.setAttribute('aria-label', t('coachSpace.discovery.youAreHere'))
      userMarker.current = new maplibre.Marker({ element: dot }).setLngLat([user.lon, user.lat]).addTo(m)
    } else {
      userMarker.current.setLngLat([user.lon, user.lat])
    }
  }, [user, ready, t])

  useEffect(() => {
    const m = map.current
    if (m && ready && focus) m.flyTo({ center: [focus.point.lon, focus.point.lat], zoom: focus.zoom, duration: 900, essential: true })
  }, [focus, ready])

  // The selected coach's marker stays above its neighbours.
  useEffect(() => {
    for (const [key, entry] of markers.current) entry.marker.getElement().style.setProperty('z-index', key === selectedId ? '3' : '1')
  }, [placed, selectedId])

  const zoomBy = (delta: number) => {
    const m = map.current
    if (m) m.easeTo({ zoom: m.getZoom() + delta, duration: 250 })
  }
  const byId = new Map(pins.map((pin) => [pin.id, pin]))
  const locale = getFormatLocale()
  const members = (placed.find((item) => item.key === openCluster)?.ids ?? []).flatMap((id) => byId.get(id) ?? [])

  return (
    <div className="relative h-full w-full overflow-hidden bg-surface">
      <div className="absolute inset-0"><div ref={container} className="coach-vector-map" style={{ width: '100%', height: '100%' }} /></div>
      {!ready && <div aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center"><span className="size-7 animate-spin rounded-full border-2 border-brand border-t-transparent" /></div>}
      {placed.map(({ key, el, ids }) => {
        const group = ids.flatMap((id) => byId.get(id) ?? [])
        if (!group.length) return null
        if (group.length > 1) {
          const sameLocation = group.every((p) => p.location.lat === group[0].location.lat && p.location.lon === group[0].location.lon)
          const canChoose = sameLocation || zoom >= 17
          return createPortal(
            <button type="button" aria-label={t(canChoose ? 'coachSpace.discovery.clusterChoose' : 'coachSpace.discovery.clusterLabel', { count: group.length })}
              onClick={(e) => {
                e.stopPropagation()
                onSelect(null)
                if (canChoose) setOpenCluster(key)
                else { setOpenCluster(null); clusterZoom(map.current, group) }
              }}
              className="grid size-12 place-items-center rounded-full border-[3px] border-white bg-brand text-base font-bold text-white shadow-lg">{group.length}</button>,
            el, key)
        }
        const pin = group[0]
        const active = pin.id === selectedId
        const stars = ratingLabel(pin.rating, locale)
        return createPortal(
          <button type="button" aria-label={pin.name} aria-pressed={active}
            onClick={(e) => { e.stopPropagation(); setOpenCluster(null); onSelect(active ? null : pin.id) }}
            className={`relative grid size-12 place-items-center rounded-full border-[3px] bg-card shadow-lg transition-transform ${active ? 'scale-125 border-accent ring-4 ring-accent/30' : 'border-accent'}`}>
            <Avatar name={pin.name} photo={pin.photo} />
            {stars && <span className="absolute -bottom-2 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-1.5 text-[10px] font-bold leading-4 text-white">★ {stars}</span>}
          </button>,
          el, key)
      })}
      {members.length > 1 && (
        <section aria-label={t('coachSpace.discovery.clusterMembers')} className="absolute inset-x-2 bottom-2 z-20 rounded-2xl border border-line bg-card p-3 shadow-2xl">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold">{t('coachSpace.discovery.clusterMembers')}</h3>
            <button type="button" aria-label={t('coachSpace.discovery.close')} onClick={() => setOpenCluster(null)} className="grid size-11 shrink-0 place-items-center rounded-full bg-surface text-xl">×</button>
          </div>
          <ul className="max-h-48 overflow-y-auto divide-y divide-line">
            {members.map((pin) => (
              <li key={pin.id}>
                <button type="button" onClick={() => { setOpenCluster(null); onSelect(pin.id) }} className="flex min-h-14 w-full items-center gap-3 px-1 py-2 text-left">
                  <Avatar name={pin.name} photo={pin.photo} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{pin.name}</span>
                    <span className="block text-xs text-muted">{pin.rating != null ? '★ ' + ratingLabel(pin.rating, locale) : t('coachSpace.reviews.none')}</span>
                    {pin.price && <span className="block text-xs font-semibold text-ink">{pin.price}</span>}
                  </span>
                  <span aria-hidden>›</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="absolute bottom-6 right-3 z-10 flex flex-col items-center gap-2">
        <button type="button" className={control} aria-label={t('coachSpace.discovery.locate')} disabled={locating} onClick={onLocate}>
          <svg aria-hidden width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>
        </button>
        <div className="flex flex-col divide-y divide-line overflow-hidden rounded-full bg-card/95 text-ink shadow-lg ring-1 ring-line/70 backdrop-blur">
          <button type="button" aria-label={t('coachSpace.directory.zoomIn')} disabled={!ready} className="grid size-11 place-items-center text-xl disabled:opacity-40" onClick={() => zoomBy(1)}>+</button>
          <button type="button" aria-label={t('coachSpace.directory.zoomOut')} disabled={!ready} className="grid size-11 place-items-center text-xl disabled:opacity-40" onClick={() => zoomBy(-1)}>−</button>
        </div>
      </div>
    </div>
  )
}

/** Zoom so the coaches of a cluster spread apart (fit them, at most street level). */
function clusterZoom(m: VectorMap | null, group: DiscoveryPin[]) {
  if (!m) return
  const lats = group.map((p) => p.location.lat)
  const lons = group.map((p) => p.location.lon)
  const span = Math.max(Math.max(...lats) - Math.min(...lats), Math.max(...lons) - Math.min(...lons))
  if (span < 0.0005) { m.easeTo({ center: [lons[0], lats[0]], zoom: 17, duration: 400 }); return }
  m.fitBounds([[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]], { padding: 80, maxZoom: 17, duration: 500 })
}
