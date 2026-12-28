import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError, SelectField } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useCoachProfile, useSaveCoachProfile, type CoachProfile } from './api'
import { INACTIVE_DAYS, OPTIONAL_KINDS, type TaskKind } from './tasks'

/** Which facts raise a task for this coach. Workouts and check-ins to review always do. */
export function TaskSettingsSheet({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const profile = useCoachProfile()
  return (
    <BottomSheet label={t('desk.settings.title')} title={t('desk.settings.title')} onClose={onClose}>
      {profile.isLoading && <p className="mt-3 text-muted">{t('common.loading')}</p>}
      {profile.isError && !profile.data && (
        <div className="mt-3 flex flex-col gap-2">
          <FormError message={t('errors.loadFailed')} />
          <Button variant="secondary" onClick={() => void profile.refetch()}>{t('common.retry')}</Button>
        </div>
      )}
      {profile.data && <SettingsForm profile={profile.data} onClose={onClose} />}
    </BottomSheet>
  )
}

function SettingsForm({ profile, onClose }: { profile: CoachProfile; onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const save = useSaveCoachProfile()
  const [muted, setMuted] = useState<TaskKind[]>(profile.muted_tasks ?? [])
  const [days, setDays] = useState<number>(profile.inactive_days ?? 7)
  const submit = () => save.mutate({ muted_tasks: muted, inactive_days: days as CoachProfile['inactive_days'] }, {
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['coach-tasks'] })
      void qc.invalidateQueries({ queryKey: ['coach-board'] })
      onClose()
    },
  })
  return (
    <form className="mt-2 flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); submit() }}>
      <p className="text-sm text-muted">{t('desk.settings.hint')}</p>
      <fieldset className="flex flex-col">
        <legend className="sr-only">{t('desk.settings.title')}</legend>
        {OPTIONAL_KINDS.map((kind) => (
          <label key={kind} className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-line text-sm last:border-0">
            <input type="checkbox" className="size-5 shrink-0 accent-brand" checked={!muted.includes(kind)}
              onChange={(e) => setMuted((old) => (e.target.checked ? old.filter((x) => x !== kind) : [...old, kind]))} />
            {t(`desk.settings.kind.${kind}`)}
          </label>
        ))}
      </fieldset>
      <SelectField label={t('desk.settings.inactiveDays')} name="inactive-days" value={days} disabled={muted.includes('inactive')} onChange={(e) => setDays(Number(e.target.value))}>
        {INACTIVE_DAYS.map((n) => <option key={n} value={n}>{t('desk.settings.days', { count: n })}</option>)}
      </SelectField>
      <FormError message={save.error ? errorMessage(save.error) : null} />
      <Button disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
    </form>
  )
}
