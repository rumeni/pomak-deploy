import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError } from '../../components/ui'

/** What opens when a workout is pressed and held: edit it, or remove it without opening it. */
export function WorkoutOptions({ title, kicker, editTo, editNote, from, removeLabel, busy, error, onRemove, onClose }: {
  title: string
  kicker?: string
  editTo: string
  /** What editing affects, when that is more than this one place. */
  editNote?: string
  /** Where the editor returns. */
  from: string
  removeLabel: string
  busy: boolean
  error: string | null
  onRemove: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  return (
    <BottomSheet label={title} kicker={kicker} title={title} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-2 pb-2">
        <FormError message={error} />
        <Button variant="secondary" disabled={busy} onClick={() => navigate(editTo, { state: { from } })}>{t('myProgram.editWorkout')}</Button>
        {editNote && <p className="px-2 pb-1 text-center text-sm text-muted">{editNote}</p>}
        <Button variant="danger" disabled={busy} onClick={onRemove}>{removeLabel}</Button>
      </div>
    </BottomSheet>
  )
}
