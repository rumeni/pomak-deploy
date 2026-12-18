import { Capacitor } from '@capacitor/core'
import { liveQuery } from 'dexie'
import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { getCurrentUserId } from '../../lib/currentUser'
import { db } from '../../lib/db'

const MAX_LATENESS_MS = 30_000
let audio: AudioContext | undefined
let lastAlert = ''

/** Must run in a real click/tap/keyboard gesture to satisfy browser autoplay policies. */
export function unlockWebRestAudio(): void {
  try {
    if (!audio || audio.state === 'closed') audio = new AudioContext()
    if (audio.state === 'suspended') void audio.resume().catch(() => undefined)
  } catch { /* Unsupported browser or disabled audio: vibration remains available. */ }
}

function playCue(notes = [[880, 0, 0.22], [1174.66, 0.31, 0.28]]) {
  if (!audio || audio.state !== 'running') return
  try {
    const start = audio.currentTime
    // Same two-tone cue as the Android resource; avoid sharp clicks.
    for (const [frequency, offset, duration] of notes) {
      const oscillator = audio.createOscillator()
      const gain = audio.createGain()
      oscillator.frequency.value = frequency
      oscillator.connect(gain)
      gain.connect(audio.destination)
      gain.gain.setValueAtTime(0, start + offset)
      gain.gain.linearRampToValueAtTime(0.25, start + offset + 0.016)
      gain.gain.setValueAtTime(0.25, start + offset + duration - 0.04)
      gain.gain.linearRampToValueAtTime(0, start + offset + duration)
      oscillator.start(start + offset)
      oscillator.stop(start + offset + duration)
      oscillator.onended = () => { oscillator.disconnect(); gain.disconnect() }
    }
  } catch { /* Never let unavailable audio interrupt a workout. */ }
}

/** One owner for preparation cues. Unchanged snapshots never restart a tick,
 * and a delayed background timer skips missed beats rather than replaying them. */
export function createWebRestCountdown() {
  let timer: ReturnType<typeof setTimeout> | undefined
  let key = ''
  let lastSecond = 4
  const cancel = () => { clearTimeout(timer); timer = undefined }
  return {
    cancel,
    sync(id: string, end: string | null, isCurrent: () => boolean) {
      cancel()
      const nextKey = end ? `${id}:${end}` : ''
      if (nextKey !== key) { key = nextKey; lastSecond = 4 }
      if (!end) return
      const deadline = Date.parse(end)
      const check = () => {
        if (!isCurrent()) return
        const remaining = deadline - Date.now()
        if (!Number.isFinite(remaining) || remaining <= 0) return
        if (remaining <= 3000) {
          const second = Math.ceil(remaining / 1000)
          if (second < lastSecond && second * 1000 - remaining <= 500) {
            lastSecond = second
            playCue([[880, 0, 0.11]])
          }
        }
        if (remaining > 1000) {
          const delay = remaining > 3000 ? remaining - 3000 : (remaining - 1) % 1000 + 1
          timer = setTimeout(check, delay)
        }
      }
      check()
    },
  }
}

/** The screen and global timer can reach the same deadline; only one emits feedback. */
export async function webRestEnded(id: string, endsAt: string, title: string, body: string): Promise<void> {
  const remaining = Date.parse(endsAt) - Date.now()
  if (!Number.isFinite(remaining) || remaining > 0 || remaining < -MAX_LATENESS_MS) return
  const key = `${id}:${endsAt}`
  if (lastAlert === key) return
  lastAlert = key
  if (document.visibilityState !== 'visible' && typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' && 'serviceWorker' in navigator) {
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      if (registration) {
        await registration.showNotification(title, {
          body, tag: 'pomak-rest-done', icon: '/pwa-192.png', badge: '/pwa-192.png',
          data: { url: '/trening/aktivan' },
        })
        return
      }
    } catch { /* Fall back to the local cue if the browser still runs this page. */ }
  }
  playCue()
  try { navigator.vibrate?.(400) } catch { /* Vibration can be restricted by the browser. */ }
}

/** Best effort in Chrome/PWA even on other Pomak screens; browsers can suspend
 * JavaScript entirely when the phone locks. Only the installed APK has a native alarm. */
export function useWebWorkoutFeedback(ownerId: string | undefined, authPending: boolean) {
  const { t } = useTranslation()
  useEffect(() => {
    if (Capacitor.isNativePlatform() || !ownerId || authPending) return
    let alive = true
    const countdown = createWebRestCountdown()
    let current: { id: string; end: string | null } | null = null
    let timeout: ReturnType<typeof setTimeout> | undefined
    const isCurrent = () => alive && getCurrentUserId() === ownerId
    const alert = (id: string, end: string) => {
      if (isCurrent()) void webRestEnded(id, end, t('workout.restDoneTitle'), t('workout.restDoneBody'))
    }
    const gesture = () => { if (current && isCurrent()) unlockWebRestAudio() }
    document.addEventListener('click', gesture, true)
    document.addEventListener('keydown', gesture, true)

    const subscription = liveQuery(() => db.activeWorkout.get(ownerId)).subscribe({
      next: (row) => {
        if (!isCurrent()) return
        clearTimeout(timeout)
        const previous = current
        const workout = row?.ownerId === ownerId ? row.workout : null
        current = workout ? { id: `${ownerId}:${workout.id}`, end: workout.rest?.endsAt ?? null } : null
        countdown.sync(current?.id ?? '', current?.end ?? null, isCurrent)
        if (!current) return
        // If the page clears a naturally expired rest before the timer callback,
        // still emit once. Skip and workout replacement must remain silent.
        if (previous?.id === current.id && previous.end && !current.end) alert(previous.id, previous.end)
        if (!current.end) return
        const { id, end } = current
        const delay = Date.parse(end) - Date.now()
        if (delay <= 0) {
          // Don't sound a stale rest merely because a page was reopened.
          if (previous?.id === id && previous.end) alert(id, end)
        } else {
          timeout = setTimeout(() => alert(id, end), delay)
        }
      },
      error: () => undefined,
    })
    return () => {
      alive = false
      countdown.cancel()
      clearTimeout(timeout)
      subscription.unsubscribe()
      document.removeEventListener('click', gesture, true)
      document.removeEventListener('keydown', gesture, true)
    }
  }, [ownerId, authPending, t])
}

export function webRestNotificationsSupported(): boolean {
  return !Capacitor.isNativePlatform() && typeof Notification !== 'undefined' &&
    typeof navigator !== 'undefined' && 'serviceWorker' in navigator
}
