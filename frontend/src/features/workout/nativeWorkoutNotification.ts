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
  openRestSettings(): Promise<void>
}
let plugin: WorkoutPlugin | undefined
function nativeWorkout(): WorkoutPlugin {
  return plugin ??= registerPlugin<WorkoutPlugin>('WorkoutNotification')
}

export function usesAndroidWorkoutNotification(): boolean {
  return Capacitor.getPlatform?.() === 'android'
}

let nativeActive = false
let acknowledgedRestEnd = 0
export function nativeWorkoutFeedbackActive(restEndsAt?: string): boolean {
  return usesAndroidWorkoutNotification() && nativeActive &&
    (restEndsAt === undefined || Date.parse(restEndsAt) === acknowledgedRestEnd)
}

export async function openRestNotificationSettings(): Promise<void> {
  await nativeWorkout().openRestSettings()
}

// Serialize durable snapshots, permission dialogs, cancellation and replacement.
// No service operation is tied to mounting or leaving ActiveWorkoutPage.
let queue = Promise.resolve()
let latestKey = ''
let permissionAskedFor = ''
let fallbackEnd: string | null = null
let fallbackWorkout = ''
// Native startup has an 8 s acknowledgement timeout. Near expiry the existing
// system alarm stays the owner instead of risking a missed or double cue.
const HANDOFF_GUARD_MS = 9_000

export async function reconcileNativeWorkoutNotice(notice: WorkoutNotice | null, force = false, isCurrent = () => true): Promise<void> {
  const key = JSON.stringify(notice)
  if (!isCurrent() || (!force && key === latestKey)) return
  latestKey = key
  if (!notice) {
    nativeActive = false
    acknowledgedRestEnd = 0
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
      acknowledgedRestEnd = 0
      await nativeWorkout().stop().catch(() => undefined)
      await cancelRestEnd()
      fallbackEnd = null
      fallbackWorkout = ''
      return
    }

    const end = notice.restEnd ? new Date(notice.restEnd).toISOString() : null
    const remaining = notice.restEnd - Date.now()
    const samePendingFallback = !nativeActive && end !== null && remaining > 0 &&
      fallbackWorkout === notice.id && fallbackEnd === end
    if (!nativeActive && !samePendingFallback) {
      // Cancel only an obsolete fallback; an unchanged pending alarm stays armed
      // until the service acknowledges its own replacement deadline.
      await cancelRestEnd()
      fallbackEnd = null
    }
    if (!isCurrent()) { latestKey = ''; return }
    if (!nativeActive && end && remaining > 0 && remaining <= HANDOFF_GUARD_MS) {
      if (!samePendingFallback) {
        await scheduleRestEnd(new Date(end), notice.doneTitle, notice.doneBody, notice.restChannel)
      }
      fallbackEnd = end
      fallbackWorkout = notice.id
      return
    }
    await nativeWorkout().sync(notice)
    nativeActive = true
    acknowledgedRestEnd = notice.restEnd
    if (samePendingFallback) await cancelRestEnd()
    fallbackEnd = null
    fallbackWorkout = ''
  } catch {
    // Unsupported plugin, Android foreground-start restriction, etc. Keep the
    // existing Capacitor alarm as a fallback; resume attempts the service again.
    nativeActive = false
    acknowledgedRestEnd = 0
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
