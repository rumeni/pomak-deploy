import { App } from '@capacitor/app'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { BottomSheet } from '../../components/BottomSheet'
import { Button, Card, FormError } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import {
  androidNotificationPermissionKey, checkAndroidNotificationPermission, isAndroid, notificationSetupDeclined,
  openAndroidNotificationSettings, requestAndroidNotificationPermission, setNotificationSetupDeclined, shouldOfferNotificationSetup,
} from '../../lib/androidNotificationPermission'
import { enablePush, PushAborted, pushRegisteredFor, pushSupported, type PushConfig } from '../../lib/push'

function useAndroidPermission() {
  const qc = useQueryClient()
  const android = isAndroid()
  const permission = useQuery({
    queryKey: androidNotificationPermissionKey,
    queryFn: checkAndroidNotificationPermission,
    enabled: android,
  })
  useEffect(() => {
    if (!android) return
    const listener = App.addListener('resume', () => {
      void qc.invalidateQueries({ queryKey: androidNotificationPermissionKey })
      void qc.invalidateQueries({ queryKey: ['push-status'] })
    })
    return () => { void listener.then((handle) => handle.remove()).catch(() => undefined) }
  }, [android, qc])
  return permission.data
}

const icons = {
  bell: 'M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4M20 3l2 3M4 3 2 6',
  messages: 'M21 11a8 8 0 0 1-8 8H5l-3 3V11a8 8 0 0 1 8-8h3a8 8 0 0 1 8 8ZM7 10h9M7 14h6',
  calendar: 'M8 2v4m8-4v4M3 10h18M5 4h14a2 2 0 0 1 2 2v9M3 19V6a2 2 0 0 1 2-2m-2 15a2 2 0 0 0 2 2h7m6-7a4 4 0 1 0 0 8 4 4 0 0 0 0-8Zm0 2v2l1 1',
  workout: 'm6 6 12 12M4 8l4-4M2 6l4-4m8 18 6-6m-2 8 4-4M2 10l8-8m4 20 8-8',
  plan: 'M8 5H5v16h14V5h-3M8 3h8v4H8zM8 12h8M8 16h8',
}
function SetupIcon({ name, hero = false }: { name: keyof typeof icons; hero?: boolean }) {
  return <span aria-hidden className={hero ? 'flex size-14 shrink-0 items-center justify-center rounded-2xl bg-brand text-white' : 'flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand-dark'}>
    <svg className={hero ? 'size-7' : 'size-5'} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={icons[name]} /></svg>
  </span>
}

/** Once on a signed-in home screen, not over an active workout or another task. */
export function NotificationSetup({ ownerId, eligible }: { ownerId: string; eligible: boolean }) {
  const qc = useQueryClient()
  const permission = useAndroidPermission()
  const supportsPush = isAndroid() && pushSupported()
  const config = useQuery({
    queryKey: ['push-config'],
    queryFn: async () => (await api.get<PushConfig>('/push/config/')).data,
    enabled: supportsPush && eligible,
  })
  const [closed, setClosed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const close = () => {
    if (busy) return
    setNotificationSetupDeclined(ownerId, true)
    setClosed(true)
  }
  const ready = !supportsPush || !!config.data
  const pushAvailable = supportsPush && !!config.data?.fcm
  if (!isAndroid() || !eligible || !ready || closed || !permission ||
      (!busy && !shouldOfferNotificationSetup(permission, pushAvailable, pushRegisteredFor(ownerId), notificationSetupDeclined(ownerId)))) return null

  const allow = async () => {
    setBusy(true)
    setError(null)
    try {
      // Bind the push attempt to the signed-in session BEFORE showing Android's prompt.
      const enabled = pushAvailable
        ? (await enablePush(config.data!)) === 'on'
        : (await requestAndroidNotificationPermission()) === 'granted'
      setNotificationSetupDeclined(ownerId, !enabled)
      setClosed(true)
    } catch (e) {
      if (!(e instanceof PushAborted)) setError(errorMessage(e))
    } finally {
      setBusy(false)
      void qc.invalidateQueries({ queryKey: androidNotificationPermissionKey })
      void qc.invalidateQueries({ queryKey: ['push-status'] })
    }
  }

  return <NotificationSetupDialog pushAvailable={pushAvailable} busy={busy} error={error} onAllow={() => void allow()} onClose={close} />
}

export function NotificationSetupDialog({ pushAvailable, busy, error, onAllow, onClose }: {
  pushAvailable: boolean; busy: boolean; error: string | null; onAllow: () => void; onClose: () => void
}) {
  const { t } = useTranslation()
  const features: (keyof typeof icons)[] = pushAvailable ? ['messages', 'calendar', 'workout', 'plan'] : ['workout']
  return (
    <BottomSheet title={t('push.setupTitle')} label={t('push.setupTitle')} onClose={onClose} leading={<SetupIcon name="bell" hero />}>
      <div className="mt-3 flex flex-col gap-4">
        <p className="text-sm leading-relaxed text-muted">{t(pushAvailable ? 'push.setupText' : 'push.setupLocalText')}</p>
        <ul className="flex flex-col gap-3">
          {features.map((name) => (
            <li key={name} className="flex items-center gap-3">
              <SetupIcon name={name} />
              <div className="min-w-0">
                <p className="font-semibold">{t(`push.setupFeatures.${name}.title`)}</p>
                <p className="text-sm text-muted">{t(`push.setupFeatures.${name}.text`)}</p>
              </div>
            </li>
          ))}
        </ul>
        <FormError message={error} />
        <Button disabled={busy} onClick={onAllow}>{t(busy ? 'common.saving' : 'push.allow')}</Button>
        <Button variant="ghost" disabled={busy} onClick={onClose}>{t('push.later')}</Button>
      </div>
    </BottomSheet>
  )
}

export function AndroidNotificationPermissionSetting() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const permission = useAndroidPermission()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  if (!isAndroid() || !permission) return null
  const canRequest = permission === 'prompt' || permission === 'prompt-with-rationale'
  const open = async () => {
    setBusy(true)
    setError(null)
    try {
      if (canRequest) await requestAndroidNotificationPermission()
      else await openAndroidNotificationSettings()
    } catch (e) { setError(errorMessage(e)) }
    finally {
      setBusy(false)
      void qc.invalidateQueries({ queryKey: androidNotificationPermissionKey })
      void qc.invalidateQueries({ queryKey: ['push-status'] })
    }
  }
  return <Card className="flex flex-col gap-2">
    <p className="font-medium">{t('push.androidTitle')}</p>
    <p className="text-sm text-muted">{t(permission === 'granted' ? 'push.androidEnabled' : 'push.androidDisabled')}</p>
    <FormError message={error} />
    <Button variant={canRequest ? 'primary' : 'secondary'} disabled={busy} onClick={() => void open()}>{t(canRequest ? 'push.allow' : 'push.systemSettings')}</Button>
  </Card>
}
