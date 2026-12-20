/* oxlint-disable react/only-export-components -- build-time entry, never hot-reloaded */
/**
 * Build-time entry (vite build --ssr, run by scripts/prerender.mjs in a happy-dom window): renders
 * the landing page for an anonymous browser visit to `/`, the same tree main.tsx hydrates.
 */
import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { prerender } from 'react-dom/static'
import { StaticRouter } from 'react-router-dom'

import { AppShell } from './app/AppShell'
import i18n, { LANGUAGES, type Language } from './i18n'
import { createQueryClient } from './lib/queryClient'

export { LANDING_DECIDE_SCRIPT, LANDING_INJECT_SCRIPT, landingTemplateId, languagePreloadScript } from './prerenderGate'
export { LANGUAGES }

export async function renderLanding(language: Language): Promise<string> {
  await i18n.changeLanguage(language)
  const { prelude } = await prerender(
    <StrictMode>
      <QueryClientProvider client={createQueryClient()}>
        <StaticRouter location="/">
          <AppShell />
        </StaticRouter>
      </QueryClientProvider>
    </StrictMode>,
  )
  return new Response(prelude).text()
}
