import { Capacitor, registerPlugin, type PermissionState } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'

export const androidNotificationPermissionKey = ['android-notification-permission'] as const
export const isAndroid = () => Capacitor.getPlatform?.() === 'android'

type NotificationSettingsBridge = {
  appNotificationStatus(): Promise<{ enabled: boolean }>
  openNotificationSettings(): Promise<void>
}
let settingsBridge: NotificationSettingsBridge | undefined
const settings = () => settingsBridge ??= registerPlugin<NotificationSettingsBridge>('WorkoutNotification')

export async function checkAndroidNotificationPermission(): Promise<PermissionState> {
  const display = (await LocalNotifications.checkPermissions()).display
  // Before Android 13, Capacitor reports the runtime permission as granted even
  // if the user has switched off this app's notifications in system settings.
  if (display === 'granted' && isAndroid()) {
    try {
      const { enabled } = await settings().appNotificationStatus()
      if (!enabled) return 'denied'
    } catch { /* Older native builds don't implement this check. */ }
  }
  return display
}

// The runtime permission is shared by push, the live workout and rest alarms.
// Android may only show one system prompt at a time.
let pending: Promise<PermissionState> | undefined
export function requestAndroidNotificationPermission(): Promise<PermissionState> {
  return pending ??= (async () => {
    const display = await checkAndroidNotificationPermission()
    return display === 'prompt' || display === 'prompt-with-rationale'
      ? (await LocalNotifications.requestPermissions()).display : display
  })().finally(() => { pending = undefined })
}

export function openAndroidNotificationSettings(): Promise<void> {
  return settings().openNotificationSettings()
}

// A dismissal or explicit push opt-out is account/device scoped, not global.
const declined = new Set<string>()
const preferenceKey = (owner: string) => `pomak.notifications.declined.${owner}`
export function notificationSetupDeclined(owner: string): boolean {
  try { return declined.has(owner) || localStorage.getItem(preferenceKey(owner)) === '1' }
  catch { return declined.has(owner) }
}
export function setNotificationSetupDeclined(owner: string, value: boolean) {
  if (value) declined.add(owner)
  else declined.delete(owner)
  try {
    if (value) localStorage.setItem(preferenceKey(owner), '1')
    else localStorage.removeItem(preferenceKey(owner))
  } catch { /* storage unavailable: remember for this session */ }
}

export function shouldOfferNotificationSetup(permission: PermissionState, pushAvailable: boolean, registered: boolean, dismissed: boolean) {
  return !dismissed && permission !== 'denied' &&
    (permission !== 'granted' || (pushAvailable && !registered))
}
