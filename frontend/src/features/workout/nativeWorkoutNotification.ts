import { App } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { liveQuery } from 'dexie'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { getCurrentUserId } from '../../lib/currentUser'
import { db, type ActiveWorkoutRow } from '../../lib/db'
import { cancelRestEnd, restNotificationAction, scheduleRestEnd } from './restNotification'

export type WorkoutNotice = {
  id: string
  name: string
  startedAt: number
  restEnd: number
  inProgress: string
  duration: string
  rest: string
  doneTitle: string
  doneBody: string
  restChannel: string
}

type WorkoutPlugin = {
  sync(options: WorkoutNotice): Promise<void>
  stop(): Promise<void>
}
let plugin: WorkoutPlugin | undefined
function nativeWorkout(): WorkoutPlugin {
  return plugin ??= registerPlugin<WorkoutPlugin>('WorkoutNotification')
}

export function usesAndroidWorkoutNotification(): boolean {
  return Capacitor.getPlatform?.() === 'android'
}

let nativeActive = false
export function nativeWorkoutFeedbackActive(): boolean {
  return usesAndroidWorkoutNotification() && nativeActive
}

// Serialize durable snapshots, permission dialogs, cancellation and replacement.
// No service operation is tied to mounting or leaving ActiveWorkoutPage.
let queue = Promise.resolve()
let latestKey = ''
let permissionAskedFor = ''
let fallbackEnd: string | null = null
let fallbackWorkout = ''

export async function reconcileNativeWorkoutNotice(notice: WorkoutNotice | null, force = false, isCurrent = () => true): Promise<void> {
  const key = JSON.stringify(notice)
  if (!isCurrent() || (!force && key === latestKey)) return
  latestKey = key
  if (!notice) {
    nativeActive = false
    permissionAskedFor = ''
    fallbackEnd = null
    fallbackWorkout = ''
    await nativeWorkout().stop().catch(() => undefined)
    await cancelRestEnd()
    return
  }

  try {
    let { display } = await LocalNotifications.checkPermissions()
    if ((display === 'prompt' || display === 'prompt-with-rationale') && permissionAskedFor !== notice.id) {
      permissionAskedFor = notice.id
      display = (await LocalNotifications.requestPermissions()).display
    }
    if (!isCurrent()) { latestKey = ''; return }
    if (display !== 'granted') {
      nativeActive = false
      await nativeWorkout().stop().catch(() => undefined)
      await cancelRestEnd()
      fallbackEnd = null
      fallbackWorkout = ''
      return
    }

    // Remove legacy/fallback alarms before switching to the native owner of rest feedback.
    if (!nativeActive) {
      await cancelRestEnd()
      fallbackEnd = null // If start fails, the cancelled alarm must be re-created.
    }
    if (!isCurrent()) { latestKey = ''; return }
    await nativeWorkout().sync(notice)
    nativeActive = true
    fallbackEnd = null
    fallbackWorkout = ''
  } catch {
    // Unsupported plugin, Android foreground-start restriction, etc. Keep the
    // existing Capacitor alarm as a fallback; resume attempts the service again.
    nativeActive = false
    await nativeWorkout().stop().catch(() => undefined)
    if (!isCurrent()) { latestKey = ''; return }
    if (fallbackWorkout !== notice.id) {
      await cancelRestEnd()
      fallbackEnd = null
      fallbackWorkout = notice.id
    }
    const end = notice.restEnd ? new Date(notice.restEnd).toISOString() : null
    const action = restNotificationAction(fallbackEnd, end, new Date())
    if (action.cancel) await cancelRestEnd()
    if (action.schedule) await scheduleRestEnd(new Date(action.schedule), notice.doneTitle, notice.doneBody, notice.restChannel)
    fallbackEnd = end
  }
}

/** Observe the saved workout across every screen, including finish, replacement and logout. */
export function useNativeWorkoutNotification(ownerId: string | undefined, authPending: boolean) {
  const { t } = useTranslation()
  useEffect(() => {
    if (!usesAndroidWorkoutNotification() || authPending) return
    let alive = true
    let lastRow: ActiveWorkoutRow | null | undefined
    let revision = 0

    const send = (row: ActiveWorkoutRow | null, force = false) => {
      const snapshot = ++revision
      const workout = row && row.ownerId === ownerId ? row.workout : null
      const notice: WorkoutNotice | null = workout ? {
        id: `${ownerId}:${workout.id}`,
        name: workout.name,
        startedAt: Date.parse(workout.startedAt),
        restEnd: workout.rest ? Date.parse(workout.rest.endsAt) : 0,
        inProgress: t('workout.inProgress'),
        duration: t('workout.durationShort'),
        rest: t('workout.rest'),
        doneTitle: t('workout.restDoneTitle'),
        doneBody: t('workout.restDoneBody'),
        restChannel: t('workout.restChannel'),
      } : null
      queue = queue.then(async () => {
        const isCurrent = () => alive && snapshot === revision && getCurrentUserId() === (ownerId ?? null)
        await reconcileNativeWorkoutNotice(notice, force, isCurrent)
      }).catch(() => undefined)
    }

    if (!ownerId) {
      send(null, true)
      return () => { alive = false }
    }

    const subscription = liveQuery(() => db.activeWorkout.get(ownerId)).subscribe({
      next: (row) => {
        if (!alive) return
        lastRow = row ?? null
        send(lastRow)
      },
      error: () => { /* Database failure must not stop an actually active workout. */ },
    })
    const resume = App.addListener('resume', () => {
      if (lastRow !== undefined) send(lastRow, true)
    })
    return () => {
      alive = false
      subscription.unsubscribe()
      void resume.then((handle) => handle.remove()).catch(() => undefined)
    }
  }, [ownerId, authPending, t])
}
