import { RouteErrorBoundary } from '../components/ErrorBoundary'
import { Toaster } from '../components/Toaster'
import { AuthProvider } from '../lib/auth'
import { HistoryTrail } from '../lib/backNavigation'
import { App } from './App'

/**
 * Everything under the router. The browser and the build-time prerender of the landing page
 * render this same tree, so React can hydrate the prerendered HTML instead of redrawing it.
 */
export function AppShell() {
  return (
    <>
      <HistoryTrail />
      <AuthProvider>
        <RouteErrorBoundary>
          <App />
        </RouteErrorBoundary>
        <Toaster />
      </AuthProvider>
    </>
  )
}
