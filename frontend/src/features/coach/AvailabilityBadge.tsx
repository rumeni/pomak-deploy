import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Field, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { AVAILABILITY, DOT, availabilityOf, type Availability, type AvailabilityStatus } from './availabilityModel'

/** "Prima nove klijente", "Još 2 slobodna mesta", "Lista čekanja"... with a status dot. */
export function AvailabilityBadge({ coach, withNote = false, className = '' }: {
  coach: { availability?: Availability; accepting_clients?: boolean }; withNote?: boolean; className?: string
}) {
  const { t } = useTranslation()
  const a = availabilityOf(coach)
  const label = a.status === 'limited' && a.open_spots
    ? t('coachSpace.availability.spotsLeft', { count: a.open_spots })
    : t(`coachSpace.availability.status_${a.status}`)
  return (
    <span className={`flex flex-col ${className}`}>
      <span className="flex items-center gap-1.5 text-xs font-semibold text-muted">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[a.status]}`} />{label}
      </span>
      {withNote && a.note && <span className="mt-0.5 text-xs text-muted [overflow-wrap:anywhere]">{a.note}</span>}
    </span>
  )
}

/**
 * The coach sets how open he is; the status saves at once, places and the note with a button.
 * Give it a `key` of the saved values so the fields start again from what was saved.
 */
export function AvailabilityEditor({ value, onSave, saving, error }: {
  value: Availability
  onSave: (patch: { availability?: AvailabilityStatus; open_spots?: number | null; availability_note?: string }) => void
  saving: boolean
  error: unknown
}) {
  const { t } = useTranslation()
  const [spots, setSpots] = useState(value.open_spots ? String(value.open_spots) : '')
  const [note, setNote] = useState(value.note)
  const spotsNumber = spots.trim() ? Number(spots) : null
  const spotsValid = spotsNumber === null || (Number.isInteger(spotsNumber) && spotsNumber >= 1 && spotsNumber <= 50)
  const changed = note.trim() !== value.note || (value.status === 'limited' && spotsNumber !== value.open_spots)
  return (
    <div className="flex flex-col gap-3">
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">{t('coachSpace.availability.title')}</legend>
        <div className="grid grid-cols-2 gap-1.5">
          {AVAILABILITY.map((status) => (
            <button key={status} type="button" aria-pressed={value.status === status} disabled={saving}
              onClick={() => value.status !== status && onSave({ availability: status })}
              className={`flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl border px-3 text-left text-sm font-semibold disabled:opacity-60 ${value.status === status ? 'border-accent bg-brand-soft text-ink' : 'border-line bg-card text-muted'}`}>
              <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[status]}`} />
              {t(`coachSpace.availability.short_${status}`)}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-xs text-muted">{t(`coachSpace.availability.hint_${value.status}`)}</p>
      </fieldset>
      <form className="flex flex-col gap-3" onSubmit={(e) => {
        e.preventDefault()
        if (!spotsValid) return
        onSave({ availability_note: note.trim(), ...(value.status === 'limited' ? { open_spots: spotsNumber } : {}) })
      }}>
        {value.status === 'limited' && (
          <Field label={`${t('coachSpace.availability.spots')} (${t('common.optional')})`} name="open-spots" inputMode="numeric"
            value={spots} onChange={(e) => setSpots(e.target.value.replace(/\D/g, '').slice(0, 2))} />
        )}
        <Field label={`${t('coachSpace.availability.note')} (${t('common.optional')})`} name="availability-note" maxLength={140}
          value={note} placeholder={t('coachSpace.availability.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
        {!spotsValid && <FormError message={t('coachSpace.availability.spotsError')} />}
        {changed && <Button size="sm" disabled={saving || !spotsValid}>{saving ? t('common.saving') : t('common.save')}</Button>}
      </form>
      <FormError message={error ? errorMessage(error) : null} />
    </div>
  )
}
