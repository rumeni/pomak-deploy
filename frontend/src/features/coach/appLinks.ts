import { App } from '@capacitor/app'

import { inviteCodeFromUrl } from './workspace'

/**
 * Chrome on Android: open the installed app at this invitation (pomak://povezi/CODE); without
 * the app, Chrome stays on the web app's own invitation page.
 */
export function appIntentLink(code: string, origin: string): string {
  const fallback = encodeURIComponent(`${origin.replace(/\/$/, '')}/povezi/${code}`)
  return `intent://povezi/${code}#Intent;scheme=pomak;package=rs.pomak.app;S.browser_fallback_url=${fallback};end`
}

function openAppLink(url: string | undefined) {
  // A notification uses an explicit MainActivity intent, not a public app-link filter.
  if (url === 'pomak://workout/active') {
    if (window.location.pathname !== '/trening/aktivan') {
      window.history.pushState({}, '', '/trening/aktivan')
      window.dispatchEvent(new PopStateEvent('popstate'))
    }
    return
  }
  const code = url ? inviteCodeFromUrl(url) : null
  if (!code) return
  const path = `/povezi/${code}`
  if (window.location.pathname === path) return
  window.history.pushState({}, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/** In the Android app: an invite link (https://…/povezi/CODE or pomak://…) opens its screen. */
export async function listenForAppLinks(): Promise<void> {
  await App.addListener('appUrlOpen', ({ url }) => openAppLink(url))
  const launch = await App.getLaunchUrl().catch(() => undefined)
  openAppLink(launch?.url)
}
