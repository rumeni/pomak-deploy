import { App } from '@capacitor/app'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Card } from '../../components/ui'
import {
  getWorkoutNotificationStatus,
  notificationProblem,
  openWorkoutNotificationSettings,
  usesAndroidWorkoutNotification,
  type WorkoutNotificationStatus,
} from './nativeWorkoutNotification'

/** Profile settings + a warning only when a visible active workout has a problem. */
export function WorkoutNotificationSetting({ duringWorkout = false }: { duringWorkout?: boolean }) {
  const { t } = useTranslation()
  const name = t('workout.inProgress')
  const [status, setStatus] = useState<WorkoutNotificationStatus | null>(null)
  const [checkedAfterStartup, setCheckedAfterStartup] = useState(false)
  useEffect(() => {
    if (!usesAndroidWorkoutNotification()) return
    let alive = true
    const check = () => void getWorkoutNotificationStatus(name).then(
      (result) => { if (alive) setStatus(result) },
      () => { if (alive) setStatus(null) },
    )
    check()
    // The foreground-service start has an acknowledgement deadline of eight seconds.
    // Don't report "not posted" while Android is still starting it / showing a prompt.
    const timer = duringWorkout ? window.setTimeout(() => {
      if (!alive) return
      setCheckedAfterStartup(true)
      check()
    }, 10_000) : null
    const handle = App.addListener('resume', check)
    return () => {
      alive = false
      if (timer !== null) window.clearTimeout(timer)
      void handle.then((h) => h.remove()).catch(() => undefined)
    }
  }, [duringWorkout, name])

  if (!usesAndroidWorkoutNotification() || !status) return null
  const problem = notificationProblem(status, duringWorkout && checkedAfterStartup)
  if (duringWorkout && !problem) return null

  return (
    <Card className="flex flex-col gap-2">
      <p className="font-medium">{t('workout.noticeSettingsTitle')}</p>
      <p className="text-sm text-muted">{t(problem ?? 'workout.noticeSettingsHint')}</p>
      <Button variant="secondary" onClick={() => void openWorkoutNotificationSettings(name).catch(() => undefined)}>
        {t('workout.noticeSettingsOpen')}
      </Button>
      {!duringWorkout && status.supportsPromotion && !status.promotionAllowed && (
        <Button variant="secondary" onClick={() => void openWorkoutNotificationSettings(name, true).catch(() => undefined)}>
          {t('workout.noticeLiveUpdatesOpen')}
        </Button>
      )}
    </Card>
  )
}
