import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError } from '../../components/ui'

/** What opens when a workout or a program is pressed and held: edit it, or remove it without opening it. */
export function WorkoutOptions({ title, kicker, editTo, onEdit, editLabel, editNote, from, also, removeLabel, busy, error, onRemove, onClose }: {
  title: string
  kicker?: string
  editTo?: string
  /** Instead of a page to edit on. */
  onEdit?: () => void
  /** "Izmeni trening" unless it is something else. */
  editLabel?: string
  /** What editing affects, when that is more than this one place. */
  editNote?: string
  /** Where the editor returns. */
  from?: string
  /** One more thing to do with it. */
  also?: { label: string } & ({ to: string } | { onClick: () => void })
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
        <Button variant="secondary" disabled={busy} onClick={() => (onEdit ? onEdit() : navigate(editTo!, { state: { from } }))}>{editLabel ?? t('myProgram.editWorkout')}</Button>
        {also && <Button variant="secondary" disabled={busy} onClick={() => ('to' in also ? navigate(also.to) : also.onClick())}>{also.label}</Button>}
        {editNote && <p className="px-2 pb-1 text-center text-sm text-muted">{editNote}</p>}
        <Button variant="danger" disabled={busy} onClick={onRemove}>{removeLabel}</Button>
      </div>
    </BottomSheet>
  )
}
