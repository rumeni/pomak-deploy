const UPDATE_CHECK_MS = 30 * 60 * 1000

/**
 * The browser looks for a new version only when the app is loaded. A phone keeps the tab open for
 * days, so people kept an old build (old filters, old screens) long after a release. Also look when
 * the app comes back to the screen and every half hour while it is open; a found update installs
 * and reloads as before (autoUpdate), and work in progress is already kept on the device.
 */
export function watchForUpdates(registration: { update: () => Promise<unknown> }, now = () => Date.now()): () => void {
  let last = now()
  const check = () => {
    if (now() - last < UPDATE_CHECK_MS || !navigator.onLine) return
    last = now()
    void registration.update().catch(() => undefined)
  }
  const onVisible = () => { if (document.visibilityState === 'visible') check() }
  document.addEventListener('visibilitychange', onVisible)
  const timer = window.setInterval(check, UPDATE_CHECK_MS)
  return () => {
    document.removeEventListener('visibilitychange', onVisible)
    window.clearInterval(timer)
  }
}
