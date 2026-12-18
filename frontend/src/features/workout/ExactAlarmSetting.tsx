import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Card } from '../../components/ui'
import { openRestNotificationSettings, usesAndroidWorkoutNotification } from './nativeWorkoutNotification'
import { webRestNotificationsSupported } from './webRestFeedback'

/**
 * Android dozvola za tačne alarme. Bez nje obaveštenje o kraju pauze može da zakasni kad je
 * telefon dugo zaključan. Korisnik je uključuje sam (aplikacija ne otvara podešavanja usred treninga).
 */
export function ExactAlarmSetting() {
  const { t } = useTranslation()
  const [state, setState] = useState<string | null>(null)

  const refresh = () =>
    LocalNotifications.checkExactNotificationSetting().then(
      (r) => setState(r.exact_alarm),
      () => setState(null),
    )

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return
    const check = () =>
      LocalNotifications.checkExactNotificationSetting().then(
        (r) => setState(r.exact_alarm),
        () => setState(null),
      )
    void check()
    // Posle povratka iz podešavanja telefona prikaži novo stanje.
    const handle = App.addListener('resume', () => void check())
    return () => void handle.then((h) => h.remove())
  }, [])

  if (!Capacitor.isNativePlatform() || state === null) return null
  const granted = state === 'granted'

  return (
    <Card className="flex flex-col gap-2">
      <p className="font-medium">{t('profile.exactAlarmsTitle')}</p>
      <p className="text-sm text-muted">{granted ? t('profile.exactAlarmsOn') : t('profile.exactAlarmsOff')}</p>
      <Button
        variant="secondary"
        onClick={() => void LocalNotifications.changeExactNotificationSetting().then(refresh, refresh)}
      >
        {t('profile.exactAlarmsChange')}
      </Button>
      {usesAndroidWorkoutNotification() && (
        <Button variant="secondary" onClick={() => void openRestNotificationSettings().catch(() => undefined)}>
          {t('profile.restSoundSettings')}
        </Button>
      )}
    </Card>
  )
}

/** Browser permission is optional; it does not promise exact delivery when Chrome is suspended. */
export function WebRestFeedbackSetting() {
  const { t } = useTranslation()
  const [permission, setPermission] = useState(() => webRestNotificationsSupported() ? Notification.permission : null)
  if (permission === null) return null
  return (
    <Card className="flex flex-col gap-2">
      <p className="font-medium">{t('profile.webRestTitle')}</p>
      <p className="text-sm text-muted">{t('profile.webRestText')}</p>
      {permission === 'denied' && <p className="text-sm text-danger">{t('push.denied')}</p>}
      {permission === 'default' && (
        <Button variant="secondary" onClick={() => void Notification.requestPermission().then(setPermission).catch(() => undefined)}>
          {t('profile.webRestEnable')}
        </Button>
      )}
    </Card>
  )
}
