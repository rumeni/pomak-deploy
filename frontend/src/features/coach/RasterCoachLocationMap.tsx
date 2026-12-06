import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Avatar } from './Avatar'
import { mapScale, measuredRadiusZoom, project, publicPoint, type RadiusFit, transformView, type Point } from './geo'

const TILE = 256
const TILE_URL = import.meta.env.VITE_COACH_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = import.meta.env.VITE_COACH_MAP_ATTRIBUTION || '© OpenStreetMap contributors'
const ATTRIBUTION_URL = import.meta.env.VITE_COACH_MAP_ATTRIBUTION_URL || 'https://www.openstreetmap.org/copyright'
export interface MapPin { id: string; label: string; location: Point; href: string; photo?: string | null; detail?: string; distance?: string }
type Pixel = { x: number; y: number }
type View = { center: Point; zoom: number }

function LocateIcon() {
  return <svg aria-hidden width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>
}
const control = 'grid size-11 place-items-center rounded-full bg-card/95 text-ink shadow-lg ring-1 ring-line/70 backdrop-blur disabled:opacity-50'

export function RasterCoachLocationMap({ center, onCenterChange, onMovingChange, pins = [], userPoint, searchPoint = userPoint, manualSearch = false, accuracyMeters, radiusKm, fitRequest, onFitConsumed, picker = false, initialZoom = 7, onLocate, locating = false, onSearch }: {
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
}) {
  const { t } = useTranslation()
  const [zoom, setZoom] = useState(initialZoom)
  const [size, setSize] = useState({ width: 512, height: 384 })
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState<string[] | null>(null)
  const [moving, setMoving] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const pointers = useRef(new Map<number, Pixel>())
  const view = useRef<View>({ center, zoom })
  useLayoutEffect(() => { view.current = { center, zoom } }, [center, zoom])

  useEffect(() => {
    const el = viewport.current
    if (!el) return
    const measure = () => {
      const { width, height } = el.getBoundingClientRect()
      if (width > 0 && height > 0) setSize((old) => old.width === width && old.height === height ? old : { width, height })
    }
    measure()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(el)
    return () => { observer?.disconnect() }
  }, [])

  useEffect(() => {
    const el = viewport.current
    if (!el || !fitRequest) return
    const next = { center: fitRequest.point, zoom: measuredRadiusZoom(fitRequest, el.getBoundingClientRect()) }
    view.current = next
    onCenterChange(next.center)
    setZoom(next.zoom)
    setSelected(null)
    onFitConsumed?.(fitRequest)
  }, [fitRequest, onCenterChange, onFitConsumed])

  function apply(next: View) {
    view.current = next
    onCenterChange(next.center)
    setZoom(next.zoom)
    setSelected(null)
    setFailed(false)
  }
  function changeZoom(delta: number) {
    const v = view.current
    apply(transformView(v.center, v.zoom, v.zoom + delta, { x: 0, y: 0 }, { x: 0, y: 0 }))
  }
  function point(e: PointerEvent<HTMLDivElement>): Pixel {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - rect.left - rect.width / 2, y: e.clientY - rect.top - rect.height / 2 }
  }
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || (e.target as Element).closest('button,a') || pointers.current.size >= 2) return
    pointers.current.set(e.pointerId, point(e))
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setMoving(true)
    onMovingChange?.(true)
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const prev = pointers.current.get(e.pointerId)
    if (!prev) return
    const next = point(e)
    if (next.x === prev.x && next.y === prev.y) return
    const other = [...pointers.current.entries()].find(([id]) => id !== e.pointerId)?.[1]
    pointers.current.set(e.pointerId, next)
    const v = view.current
    if (!other) {
      apply(transformView(v.center, v.zoom, v.zoom, prev, next))
      return
    }
    const oldDistance = Math.max(1, Math.hypot(prev.x - other.x, prev.y - other.y))
    const newDistance = Math.max(1, Math.hypot(next.x - other.x, next.y - other.y))
    const midpoint = (p: Pixel) => ({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 })
    apply(transformView(v.center, v.zoom, v.zoom + Math.log2(newDistance / oldDistance), midpoint(prev), midpoint(next)))
  }
  function end(e: PointerEvent<HTMLDivElement>) {
    pointers.current.delete(e.pointerId)
    if (!pointers.current.size) {
      setMoving(false)
      onMovingChange?.(false)
    }
  }
  function keyboard(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== e.currentTarget) return
    const deltas: Record<string, Pixel> = { ArrowLeft: { x: 80, y: 0 }, ArrowRight: { x: -80, y: 0 }, ArrowUp: { x: 0, y: 80 }, ArrowDown: { x: 0, y: -80 } }
    const v = view.current
    if (deltas[e.key]) {
      e.preventDefault()
      apply(transformView(v.center, v.zoom, v.zoom, { x: 0, y: 0 }, deltas[e.key]))
    } else if (e.key === '+' || e.key === '=' || e.key === '-') {
      e.preventDefault()
      changeZoom(e.key === '-' ? -1 : 1)
    }
  }

  // Real CSS pixels: preserve square map tiles at every aspect ratio. Fractional zoom
  // scales the existing XYZ level smoothly between integer levels during pinch.
  const tileZoom = Math.floor(zoom)
  const scale = 2 ** (zoom - tileZoom)
  const tileSize = TILE * scale
  const world = project(center, zoom)
  const left = world.x - size.width / 2
  const top = world.y - size.height / 2
  const n = 2 ** tileZoom
  const tiles = []
  for (let y = Math.floor(top / tileSize); y < Math.ceil((top + size.height) / tileSize); y++) {
    if (y < 0 || y >= n) continue
    for (let x = Math.floor(left / tileSize); x < Math.ceil((left + size.width) / tileSize); x++) {
      const tx = ((x % n) + n) % n
      tiles.push({ key: tileZoom + '/' + x + '/' + y, url: TILE_URL.replace('{z}', String(tileZoom)).replace('{x}', String(tx)).replace('{y}', String(y)), x: x * tileSize - left, y: y * tileSize - top })
    }
  }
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
  const distanceScale = mapScale(center, zoom)
  const active = selected ? pins.filter((pin) => selected.includes(pin.id)) : []
  const user = userPoint ? position(userPoint) : null
  const search = searchPoint ? position(searchPoint) : null
  const radiusPixels = searchPoint && radiusKm ? radiusKm * 256 * 2 ** zoom / (40075.017 * Math.cos(searchPoint.lat * Math.PI / 180)) : 0
  const accuracyPixels = userPoint && accuracyMeters ? Math.max(8, accuracyMeters / 1000 * 256 * 2 ** zoom / (40075.017 * Math.cos(userPoint.lat * Math.PI / 180))) : 0
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-card">
      <div ref={viewport} role="region" aria-label={t('coachSpace.directory.map')} tabIndex={0}
        className={`relative h-[min(68dvh,620px)] min-h-[340px] w-full touch-none select-none overflow-hidden bg-surface outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand ${moving ? 'cursor-grabbing' : 'cursor-grab'}`}
        onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end} onKeyDown={keyboard}
        onDoubleClick={(e) => { if (!(e.target as Element).closest('button,a')) changeZoom(1) }}>
        {tiles.map((tile) => <img key={tile.key} src={tile.url} alt="" draggable={false} onError={() => setFailed(true)}
          className="pointer-events-none absolute max-w-none" style={{ left: tile.x, top: tile.y, width: tileSize + 0.5, height: tileSize + 0.5 }} />)}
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
        {onSearch && <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-3"><button type="button" onClick={() => { if (!pointers.current.size && !locating) onSearch(view.current.center) }} disabled={locating || moving} className="pointer-events-auto flex min-h-11 items-center gap-2 rounded-full bg-card/95 px-4 text-xs font-bold text-ink shadow-lg ring-1 ring-line/70 backdrop-blur disabled:opacity-60"><svg aria-hidden className="size-4 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>{t('coachSpace.directory.searchHere')}</button></div>}
        <div className="absolute bottom-14 right-3 z-30 flex flex-col items-center gap-2">
          {onLocate && <button type="button" className={control} aria-label={t('coachSpace.directory.nearMe')} disabled={locating} onClick={onLocate}><LocateIcon /></button>}
          <div className="flex flex-col divide-y divide-line overflow-hidden rounded-full bg-card/95 text-ink shadow-lg ring-1 ring-line/70 backdrop-blur">
            <button type="button" aria-label={t('coachSpace.directory.zoomIn')} disabled={zoom >= 18} className="grid size-11 place-items-center text-xl disabled:opacity-40" onClick={() => changeZoom(1)}>+</button>
            <button type="button" aria-label={t('coachSpace.directory.zoomOut')} disabled={zoom <= 3} className="grid size-11 place-items-center text-xl disabled:opacity-40" onClick={() => changeZoom(-1)}>−</button>
          </div>
        </div>
        <div aria-hidden className="pointer-events-none absolute bottom-14 left-3 z-20 rounded-lg bg-card/95 px-2 py-1.5 text-center text-[10px] font-semibold text-ink shadow-sm ring-1 ring-line/50">
          <span>{distanceScale.meters >= 1000 ? `${distanceScale.meters / 1000} km` : `${distanceScale.meters} m`}</span>
          <div className="h-1.5 border-x border-b-2 border-current" style={{ width: distanceScale.pixels }} />
        </div>
        <a href={ATTRIBUTION_URL} target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 z-30 bg-white/95 px-1 text-[10px] text-black underline">{ATTRIBUTION}</a>
      </div>
      {failed && <p role="status" className="px-3 py-2 text-xs text-muted">{t('coachSpace.directory.tileError')}</p>}
      {active.length > 0 && <div className="space-y-2 rounded-t-2xl border-t border-line bg-card p-3 shadow-sm">
        <div className="flex justify-between items-center"><p className="text-xs font-semibold text-muted">{t('coachSpace.directory.selectedCoaches')}</p><button type="button" aria-label={t('coachSpace.directory.closeMapSelection')} className="grid size-11 place-items-center rounded-full bg-surface text-xl" onClick={() => setSelected(null)}>×</button></div>
        {active.map((pin) => <Link key={pin.id} to={pin.href} aria-label={pin.label} className="flex items-center gap-3 rounded-xl bg-surface p-3">
          <Avatar name={pin.label} photo={pin.photo} /><span className="min-w-0 flex-1"><span className="block truncate font-bold">{pin.label}</span>{pin.detail && <span className="block truncate text-xs text-muted">{pin.detail}</span>}{pin.distance && <span className="block text-xs font-semibold text-brand-dark">{pin.distance}</span>}</span><span className="text-sm font-semibold text-brand-dark">{t('coachSpace.directory.viewProfile')} ›</span>
        </Link>)}
      </div>}
    </div>
  )
}
