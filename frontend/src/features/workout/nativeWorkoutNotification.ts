import { App } from '@capacitor/app'
import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { liveQuery } from 'dexie'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { checkAndroidNotificationPermission, requestAndroidNotificationPermission } from '../../lib/androidNotificationPermission'
import { getCurrentUserId } from '../../lib/currentUser'
import { db, type ActiveWorkoutRow } from '../../lib/db'
import { applyNativeRestEdit } from './nativeRestEdit'
import { workoutNoticeSnapshot } from './workoutNoticeSnapshot'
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
} & ReturnType<typeof workoutNoticeSnapshot>

export type WorkoutNotificationStatus = {
  appEnabled: boolean
  importance: number
  hidden: boolean
  posted: boolean
  supportsPromotion: boolean
  promotionAllowed: boolean
}

export function notificationProblem(status: WorkoutNotificationStatus, duringWorkout: boolean) {
  if (!status.appEnabled) return 'workout.noticePermissionOff'
  if (status.importance === 0 || status.hidden) return 'workout.noticeChannelHidden'
  if (status.importance < 3) return 'workout.noticeChannelSilent'
  if (duringWorkout && !status.posted) return 'workout.noticeNotPosted'
  return null
}

type WorkoutPlugin = {
  sync(options: WorkoutNotice): Promise<{ restEnd: number } | undefined>
  stop(options?: { discard?: boolean }): Promise<void>
  readRestEnd(options: { id: string; restEnd: number }): Promise<{ restEnd: number }>
  addListener(event: 'restChanged', listener: () => void): Promise<PluginListenerHandle>
  openRestSettings(): Promise<void>
  workoutStatus(options: { name: string }): Promise<WorkoutNotificationStatus>
  openWorkoutSettings(options: { name: string; promotion: boolean }): Promise<void>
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

export function getWorkoutNotificationStatus(name: string): Promise<WorkoutNotificationStatus> {
  return nativeWorkout().workoutStatus({ name })
}

export function openWorkoutNotificationSettings(name: string, promotion = false): Promise<void> {
  return nativeWorkout().openWorkoutSettings({ name, promotion })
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

export async function reconcileNativeWorkoutNotice(notice: WorkoutNotice | null, force = false, isCurrent = () => true, onRestChange?: (end: number) => Promise<unknown>): Promise<void> {
  const key = JSON.stringify(notice)
  if (!isCurrent() || (!force && key === latestKey)) return
  latestKey = key
  if (!notice) {
    nativeActive = false
    acknowledgedRestEnd = 0
    permissionAskedFor = ''
    fallbackEnd = null
    fallbackWorkout = ''
    await nativeWorkout().stop({ discard: true }).catch(() => undefined)
    await cancelRestEnd()
    return
  }

  // A process/WebView restart may leave a durable lock-screen edit unacknowledged.
  // Import it before permission checks or the short-rest alarm handoff can use an old end.
  if (onRestChange && notice.restEnd) {
    try {
      const { restEnd } = await nativeWorkout().readRestEnd({ id: notice.id, restEnd: notice.restEnd })
      if (!isCurrent()) { latestKey = ''; return }
      if (restEnd !== notice.restEnd && await onRestChange(restEnd)) {
        latestKey = ''
        if (nativeActive) acknowledgedRestEnd = restEnd
        return // the committed IndexedDB row triggers a fresh snapshot
      }
    } catch { /* Older native bridge or unavailable storage: normal sync/fallback remains usable. */ }
  }

  try {
    let display = await checkAndroidNotificationPermission()
    if ((display === 'prompt' || display === 'prompt-with-rationale') && permissionAskedFor !== notice.id) {
      permissionAskedFor = notice.id
      display = await requestAndroidNotificationPermission()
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
    const result = await nativeWorkout().sync(notice)
    nativeActive = true
    acknowledgedRestEnd = result?.restEnd ?? notice.restEnd
    if (acknowledgedRestEnd !== notice.restEnd) {
      // A storage failure must not stop the service or arm an obsolete fallback.
      await onRestChange?.(acknowledgedRestEnd).catch(() => { latestKey = '' })
    }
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

/** Before the page consumes expiry, import a pending lock-screen edit if there is one. */
export async function importNativeRestEdit(id: string, endsAt: string): Promise<boolean> {
  const ownerId = getCurrentUserId()
  if (!ownerId || !usesAndroidWorkoutNotification()) return false
  const restEnd = Date.parse(endsAt)
  try {
    const result = await nativeWorkout().readRestEnd({ id, restEnd })
    if (result.restEnd === restEnd) return false
    await applyNativeRestEdit(ownerId, id, restEnd, result.restEnd)
    return true
  } catch {
    return false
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
        ...workoutNoticeSnapshot(workout, t),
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
        await reconcileNativeWorkoutNotice(notice, force, isCurrent, async (end) => {
          return ownerId && notice ? applyNativeRestEdit(ownerId, notice.id, notice.restEnd, end) : false
        })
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
    const action = nativeWorkout().addListener('restChanged', () => {
      if (lastRow !== undefined) send(lastRow, true)
    }).catch(() => undefined)
    return () => {
      alive = false
      subscription.unsubscribe()
      void action.then((handle) => handle?.remove()).catch(() => undefined)
      void resume.then((handle) => handle.remove()).catch(() => undefined)
    }
  }, [ownerId, authPending, t])
}
