import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'

import { App } from './app/App'
import { RouteErrorBoundary } from './components/ErrorBoundary'
import { Toaster } from './components/Toaster'
import './i18n'
import './index.css'
import { AuthProvider } from './lib/auth'
import { HistoryTrail } from './lib/backNavigation'
import { setupNative } from './lib/native'
import { createQueryClient } from './lib/queryClient'
import { initializeTheme } from './lib/theme'

const queryClient = createQueryClient()

initializeTheme()
void setupNative()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <HistoryTrail />
        <AuthProvider>
          <RouteErrorBoundary>
            <App />
          </RouteErrorBoundary>
          <Toaster />
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
)
