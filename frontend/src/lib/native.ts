import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'

import { listenForAppLinks } from '../features/coach/appLinks'
import { handleBackButton } from './backNavigation'
import { listenForNativePushTaps, startPushRecovery } from './push'
import { watchForUpdates } from './swUpdates'
import { subscribeTheme } from './theme'

/** Podešavanja koja važe samo u Android aplikaciji; u pregledaču registruje service worker. */
export async function setupNative(): Promise<void> {
  // Push registrations left to remove (an offline sign-out, an app closed mid-request).
  startPushRecovery()

  if (!Capacitor.isNativePlatform()) {
    // U APK-u su fajlovi već na telefonu; service worker bi tamo samo usporio start
    // i mogao da posluži stari kod posle ažuriranja aplikacije.
    const { registerSW } = await import('virtual:pwa-register')
    registerSW({ immediate: true, onRegisteredSW: (_url, registration) => { if (registration) watchForUpdates(registration) } })
    return
  }

  // Dark mode also needs readable Android status-bar icons. Capacitor names
  // styles by icon colour: Dark = light icons, Light = dark icons.
  const syncStatusBar = () => {
    const dark = document.documentElement.dataset.pomakMode === 'dark'
    void Promise.allSettled([
      StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }),
      StatusBar.setBackgroundColor({ color: dark ? '#0a110e' : '#edf1ee' }),
    ])
  }
  syncStatusBar()
  subscribeTheme(syncStatusBar)

  // A tapped push notification opens its screen (only in builds with Firebase).
  await listenForNativePushTaps().catch(() => undefined)
  // An invite link from Viber, WhatsApp, SMS… opens the connect screen in the app.
  await listenForAppLinks().catch(() => undefined)

  // Sistemsko dugme "nazad" vraća na prethodni ekran, a sa početnog izlazi iz aplikacije.
  // Otvoren meni (BottomSheet) se prvo zatvara.
  await App.addListener('backButton', ({ canGoBack }) => handleBackButton(canGoBack, () => void App.exitApp()))
}
