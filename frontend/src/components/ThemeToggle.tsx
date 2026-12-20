import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'

import { setTheme, subscribeTheme } from '../lib/theme'

const shownMode = () => (document.documentElement.dataset.pomakMode === 'dark' ? 'dark' : 'light')

/**
 * Light or dark in one tap, for the public site's header. It writes the same choice as the
 * Theme setting in Profile, so the app opens the way the site was left.
 */
export function ThemeToggle() {
  const { t } = useTranslation()
  const mode = useSyncExternalStore(subscribeTheme, shownMode, () => 'light')
  const next = mode === 'dark' ? 'light' : 'dark'
  return (
    <button type="button" onClick={() => setTheme(next)} aria-label={t(next === 'dark' ? 'site.nav.themeDark' : 'site.nav.themeLight')}
      className="grid size-11 shrink-0 place-items-center rounded-full bg-card text-brand-dark ring-1 ring-line active:bg-brand-soft">
      {mode === 'dark' ? (
        <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </svg>
      ) : (
        <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />
        </svg>
      )}
    </button>
  )
}
