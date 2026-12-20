import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'

import { AppShell } from './app/AppShell'
import './i18n'
import './index.css'
import { setupNative } from './lib/native'
import { createQueryClient } from './lib/queryClient'
import { initializeTheme } from './lib/theme'
import { canHydrateLanding, PRERENDER_ATTRIBUTE } from './prerenderGate'

const queryClient = createQueryClient()

initializeTheme()
void setupNative()

const container = document.getElementById('root')!
const tree = (
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AppShell />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>
)

// index.html carries the landing page prerendered at build time; its inline script puts it in
// #root only for an anonymous visit to `/` in a browser. React then takes over that HTML as is.
if (container.hasAttribute(PRERENDER_ATTRIBUTE) && canHydrateLanding()) {
  hydrateRoot(container, tree)
} else {
  container.removeAttribute(PRERENDER_ATTRIBUTE)
  container.replaceChildren()
  createRoot(container).render(tree)
}
