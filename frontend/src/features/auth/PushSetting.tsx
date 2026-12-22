import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Card, FormError } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { androidNotificationPermissionKey, isAndroid, openAndroidNotificationSettings, setNotificationSetupDeclined } from '../../lib/androidNotificationPermission'
import { useAuth } from '../../lib/auth'
import { useCoachProfile, useSaveCoachProfile } from '../coach/api'
import { disablePush, enablePush, PushAborted, pushStatus, pushSupported, type PushConfig, type PushStatus } from '../../lib/push'

/** Notifications on this device: new messages, plan changes, the coach's instructions. */
export function PushSetting() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const { me } = useAuth()
  const supported = pushSupported() && !!me
  const config = useQuery({
    queryKey: ['push-config'],
    queryFn: async () => (await api.get<PushConfig & { devices: number }>('/push/config/')).data,
    enabled: supported,
  })
  const statusKey = ['push-status', me?.id ?? '', config.data?.web_public_key ?? null, config.data?.fcm ?? false]
  const status = useQuery({
    queryKey: statusKey,
    queryFn: () => pushStatus(config.data!, me!.id),
    enabled: !!config.data && !!me,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!supported || config.isError) return null
  const state: PushStatus | undefined = status.data
  if (state === 'unavailable' || state === 'unsupported') return null

  const toggle = async () => {
    setBusy(true)
    setError(null)
    try {
      const next = state === 'on' ? await disablePush() : await enablePush(config.data!)
      qc.setQueryData(statusKey, next)
      if (me && isAndroid()) setNotificationSetupDeclined(me.id, next !== 'on')
    } catch (e) {
      if (!(e instanceof PushAborted)) setError(errorMessage(e))
      void status.refetch()
    } finally {
      setBusy(false)
      void qc.invalidateQueries({ queryKey: androidNotificationPermissionKey })
    }
  }

  return (
    <Card className="flex flex-col gap-2">
      <p className="font-medium">{t('push.title')}</p>
      <p className="text-sm text-muted">{t('push.text')}</p>
      {state === 'denied' && <p className="text-sm text-danger">{t('push.denied')}</p>}
      <FormError message={error} />
      {state === 'denied' && isAndroid() && (
        <Button variant="secondary" onClick={() => void openAndroidNotificationSettings().catch((e) => setError(errorMessage(e)))}>{t('push.systemSettings')}</Button>
      )}
      {state && state !== 'denied' && (
        <Button variant={state === 'on' ? 'secondary' : 'primary'} disabled={busy} onClick={() => void toggle()}>
          {busy ? t('common.saving') : state === 'on' ? t('push.turnOff') : t('push.turnOn')}
        </Button>
      )}
    </Card>
  )
}

/** A coach: hear when a client finishes a workout (on by default; one with many clients may turn it off). */
export function ClientWorkoutsSetting() {
  const { t } = useTranslation()
  const profile = useCoachProfile()
  const save = useSaveCoachProfile()
  if (!profile.data) return null
  const on = profile.data.notify_client_workouts !== false
  return (
    <Card className="flex flex-col gap-2">
      <label className="flex min-h-11 items-center justify-between gap-3">
        <span>
          <span className="block font-medium">{t('push.clientWorkouts')}</span>
          <span className="block text-sm text-muted">{t('push.clientWorkoutsText')}</span>
        </span>
        <input type="checkbox" className="size-6 shrink-0 accent-[var(--color-accent)]" checked={on} disabled={save.isPending}
          onChange={() => save.mutate({ notify_client_workouts: !on })} />
      </label>
      <FormError message={save.error ? errorMessage(save.error) : null} />
    </Card>
  )
}
