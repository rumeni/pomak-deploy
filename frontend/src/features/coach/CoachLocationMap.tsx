import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { project, unproject, publicPoint, type Point } from './geo'

const WIDTH = 512
const HEIGHT = 384
const TILE = 256
// Optional production tile provider. Must use standard XYZ coordinates and preserve attribution.
const TILE_URL = import.meta.env.VITE_COACH_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUTION = import.meta.env.VITE_COACH_MAP_ATTRIBUTION || '© OpenStreetMap contributors'
const ATTRIBUTION_URL = import.meta.env.VITE_COACH_MAP_ATTRIBUTION_URL || 'https://www.openstreetmap.org/copyright'

export interface MapPin { id: string; label: string; location: Point; href: string }

export function CoachLocationMap({ center, onCenterChange, pins = [], userPoint, radiusKm, picker = false, initialZoom = 7 }: {
  center: Point
  onCenterChange: (point: Point) => void
  pins?: MapPin[]
  userPoint?: Point | null
  radiusKm?: number
  picker?: boolean
  initialZoom?: number
}) {
  const { t } = useTranslation()
  const [zoom, setZoom] = useState(initialZoom)
  const [failed, setFailed] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  const drag = useRef<{ x: number; y: number; width: number; height: number; pointer: number } | null>(null)
  const world = project(center, zoom)
  const left = world.x - WIDTH / 2
  const top = world.y - HEIGHT / 2
  const n = 2 ** zoom
  const tiles = []
  for (let y = Math.floor(top / TILE); y < Math.ceil((top + HEIGHT) / TILE); y++) {
    if (y < 0 || y >= n) continue
    for (let x = Math.floor(left / TILE); x < Math.ceil((left + WIDTH) / TILE); x++) {
      const tx = ((x % n) + n) % n
      const url = TILE_URL.replace('{z}', String(zoom)).replace('{x}', String(tx)).replace('{y}', String(y))
      tiles.push({ key: zoom + '/' + x + '/' + y, url, x: x * TILE - left, y: y * TILE - top })
    }
  }
  const position = (point: Point) => {
    const p = project(point, zoom)
    const size = n * TILE
    const dx = ((p.x - world.x + size / 2) % size + size) % size - size / 2
    return { x: WIDTH / 2 + dx, y: p.y - top }
  }
  const move = (dx: number, dy: number) => {
    onCenterChange(unproject(world.x + dx, world.y + dy, zoom))
    setSelected(null)
  }
  const groups = new Map<string, MapPin[]>()
  for (const pin of pins) {
    if (!publicPoint(pin.location.lat, pin.location.lon)) continue
    const pos = position(pin.location)
    if (pos.x < 0 || pos.x > WIDTH || pos.y < 0 || pos.y > HEIGHT) continue
    // Group visually overlapping markers, not just identical coordinates.
    const key = Math.round(pos.x / 48) + ',' + Math.round(pos.y / 48)
    groups.set(key, [...(groups.get(key) ?? []), pin])
  }
  const selectedPins = selected ? groups.get(selected) : undefined
  const user = userPoint ? position(userPoint) : null
  const radiusPixels = userPoint && radiusKm ? radiusKm * n * TILE / (40075.017 * Math.cos(userPoint.lat * Math.PI / 180)) : 0
  return (
    <div className="flex flex-col gap-2">
      <div
        role="region" aria-label={t('coachSpace.directory.map')}
        className="relative aspect-[4/3] w-full touch-none select-none overflow-hidden rounded-2xl bg-surface ring-1 ring-line"
        onPointerDown={(e) => {
          if (e.button !== 0 || (e.target as Element).closest('button,a')) return
          const rect = e.currentTarget.getBoundingClientRect()
          if (!rect.width || !rect.height) return
          drag.current = { x: e.clientX, y: e.clientY, width: rect.width, height: rect.height, pointer: e.pointerId }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerUp={(e) => {
          const start = drag.current
          if (!start || start.pointer !== e.pointerId) return
          drag.current = null
          move((start.x - e.clientX) * WIDTH / start.width, (start.y - e.clientY) * HEIGHT / start.height)
        }}
        onPointerCancel={() => { drag.current = null }}
      >
        {tiles.map((tile) => <img key={tile.key} src={tile.url} alt="" draggable={false} onError={() => setFailed(true)}
          className="pointer-events-none absolute max-w-none"
          style={{ left: tile.x / WIDTH * 100 + '%', top: tile.y / HEIGHT * 100 + '%', width: TILE / WIDTH * 100 + '%', height: TILE / HEIGHT * 100 + '%' }} />)}
        {user && radiusPixels > 0 && radiusPixels < WIDTH * 4 && (
          <span aria-hidden className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-blue-600/60 bg-blue-500/10"
            style={{ left: user.x / WIDTH * 100 + '%', top: user.y / HEIGHT * 100 + '%', width: radiusPixels * 2 / WIDTH * 100 + '%', height: radiusPixels * 2 / HEIGHT * 100 + '%' }} />
        )}
        {user && user.x >= 0 && user.x <= WIDTH && user.y >= 0 && user.y <= HEIGHT && (
          <span role="img" aria-label={t('coachSpace.directory.searchCenter')} className="pointer-events-none absolute z-10 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-600 shadow"
            style={{ left: user.x / WIDTH * 100 + '%', top: user.y / HEIGHT * 100 + '%' }} />
        )}
        {[...groups.entries()].map(([key, group]) => {
          const pos = position(group[0].location)
          if (pos.x < 0 || pos.x > WIDTH || pos.y < 0 || pos.y > HEIGHT) return null
          const style = { left: pos.x / WIDTH * 100 + '%', top: pos.y / HEIGHT * 100 + '%' }
          const label = group.map((pin) => pin.label).join(', ')
          const cls = 'absolute z-20 grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-white bg-brand text-sm font-bold text-white shadow'
          return group.length === 1
            ? <Link key={key} to={group[0].href} aria-label={label} title={label} className={cls} style={style}>●</Link>
            : <button key={key} type="button" aria-label={label} title={label} className={cls} style={style} onClick={() => setSelected(key)}>{group.length}</button>
        })}
        {picker && <span aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 z-30 -translate-x-1/2 -translate-y-1/2 text-3xl font-bold text-red-600 drop-shadow">+</span>}
        <a href={ATTRIBUTION_URL} target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 z-30 bg-white/90 px-1 text-[10px] text-black underline">{ATTRIBUTION}</a>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-1">
        {([[-100, 0, '←', t('coachSpace.directory.pan_west')], [0, -100, '↑', t('coachSpace.directory.pan_north')], [0, 100, '↓', t('coachSpace.directory.pan_south')], [100, 0, '→', t('coachSpace.directory.pan_east')]] as const).map(([x, y, label, description]) =>
          <button key={label} type="button" aria-label={description} className="min-h-10 min-w-10 rounded-lg border border-line bg-card font-bold" onClick={() => move(x, y)}>{label}</button>)}
        <button type="button" aria-label={t('coachSpace.directory.zoomOut')} disabled={zoom <= 3} className="min-h-10 min-w-10 rounded-lg border border-line bg-card font-bold disabled:opacity-40" onClick={() => { setZoom((z) => z - 1); setSelected(null) }}>−</button>
        <button type="button" aria-label={t('coachSpace.directory.zoomIn')} disabled={zoom >= 17} className="min-h-10 min-w-10 rounded-lg border border-line bg-card font-bold disabled:opacity-40" onClick={() => { setZoom((z) => z + 1); setSelected(null) }}>+</button>
      </div>
      {failed && <p role="status" className="text-xs text-muted">{t('coachSpace.directory.tileError')}</p>}
      {selectedPins && <div className="flex flex-col gap-1 rounded-xl border border-line p-2">
        {selectedPins.map((pin) => <Link key={pin.id} to={pin.href} className="py-2 text-sm font-semibold text-brand-dark underline">{pin.label}</Link>)}
      </div>}
    </div>
  )
}
