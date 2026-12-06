import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Avatar } from './Avatar'
import type { MapPin } from './RasterCoachLocationMap'

/** Immediately visible preview shared by both renderers. */
export function MapCoachPreview({ pins, onClose }: { pins: MapPin[]; onClose: () => void }) {
  const { t } = useTranslation()
  return (
    <section aria-label={t('coachSpace.directory.selectedCoaches')} className="absolute inset-x-2 bottom-8 z-40 max-h-[65%] touch-pan-y overflow-y-auto overscroll-contain rounded-2xl border border-line bg-card p-3 shadow-2xl">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wide text-muted">{t('coachSpace.directory.selectedCoaches')}</p>
        <button type="button" aria-label={t('coachSpace.directory.closeMapSelection')} className="grid size-11 shrink-0 place-items-center rounded-full bg-surface text-xl" onClick={onClose}>×</button>
      </div>
      <div className="space-y-3">
        {pins.map(pin => <article key={pin.id} className="space-y-2 rounded-xl bg-surface p-3">
          <div className="flex items-center gap-3">
            <Avatar name={pin.label} photo={pin.photo} size="lg" />
            <div className="min-w-0 flex-1">
              <p className="break-words text-base font-bold leading-tight">{pin.label}</p>
              <p className="text-xs text-muted">{[pin.experience, pin.mode].filter(Boolean).join(' · ')}</p>
              {pin.distance && <p className="text-xs font-semibold text-brand-dark">{pin.distance}</p>}
            </div>
          </div>
          {pin.detail && <p className="flex items-start gap-1.5 text-xs text-muted"><svg aria-hidden className="size-4 shrink-0 text-accent" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2"/></svg>{pin.detail}</p>}
          {!!pin.specialties?.length && <div className="flex flex-wrap gap-1">{pin.specialties.slice(0, 3).map(s => <span key={s} className="rounded-full bg-brand-soft px-2 py-1 text-xs font-semibold text-brand-dark">{s}</span>)}</div>}
          {pin.accepting !== undefined && <p className="flex items-center gap-1.5 text-xs font-medium text-muted"><span aria-hidden className={`size-2 rounded-full ${pin.accepting ? 'bg-emerald-500' : 'bg-muted'}`} />{t(pin.accepting ? 'coachSpace.directory.acceptingNew' : 'coachSpace.directory.notAccepting')}</p>}
          <Link to={pin.href} aria-label={pin.label} className="app-button flex min-h-11 items-center justify-center gap-2 rounded-xl bg-accent px-3 text-sm font-bold text-black">{t('coachSpace.directory.viewProfile')} <span aria-hidden>›</span></Link>
        </article>)}
      </div>
    </section>
  )
}
