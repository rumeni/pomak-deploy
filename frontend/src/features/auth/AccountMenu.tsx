import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation } from 'react-router-dom'

import { useAuth } from '../../lib/auth'
import { mayLeave } from '../../lib/leaveGuard'
import { initials } from '../coach/workspace'
import { useLogout } from './useLogout'

/**
 * The person's round initials in the header of every screen. A tap opens a small menu: settings,
 * a coach's public profile, and logging out, so none of them is at the bottom of a long page.
 */
export function AccountMenu() {
  const { t } = useTranslation()
  const { me } = useAuth()
  const { pathname } = useLocation()
  const logout = useLogout()
  // Open on this screen only: another screen closes it.
  const [openOn, setOpenOn] = useState<string | null>(null)
  const open = openOn === pathname
  const setOpen = (value: boolean | ((was: boolean) => boolean)) => setOpenOn((was) => ((typeof value === 'function' ? value(was === pathname) : value) ? pathname : null))
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  // A tap outside or Escape closes it.
  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => { if (!box.current?.contains(event.target as Node)) setOpenOn(null) }
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpenOn(null); button.current?.focus() } }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape) }
  }, [open])

  if (!me) return null
  // Unsaved work on this screen (a workout being edited) is asked about first, as by the tab bar.
  const guard = (event: { preventDefault: () => void }) => { if (!mayLeave()) event.preventDefault() }
  const name = me.profile.display_name || me.email || '?'
  const item = 'flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left font-medium active:bg-brand-soft hover:bg-brand-soft'
  return (
    <div ref={box} className="relative shrink-0">
      <button
        ref={button} type="button" onClick={() => setOpen((o) => !o)}
        aria-label={t('account.menuAria')} aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined}
        className="flex size-11 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-ink ring-1 ring-line"
      >
        {initials(name)}
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label={t('account.menuAria')} className="absolute right-0 top-full z-50 mt-2 w-64 rounded-2xl bg-card p-2 text-left text-base font-normal text-ink shadow-lg ring-1 ring-line [text-shadow:none]">
          <div className="px-3 pb-2 pt-1">
            <p className="truncate font-semibold">{me.profile.display_name || t('profile.noName')}</p>
            <p className="truncate text-sm text-muted">{me.email}</p>
          </div>
          <div className="border-t border-line pt-1">
            <Link role="menuitem" to="/profil" onClick={guard} className={item}>
              <Icon path="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
              {t('account.settings')}
            </Link>
            {me.profile.is_coach && (
              <Link role="menuitem" to="/trener/profil" onClick={guard} className={item}>
                <Icon path="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z" />
                {t('account.coachProfile')}
              </Link>
            )}
          </div>
          <div className="mt-1 border-t border-line pt-1">
            <button role="menuitem" type="button" onClick={() => { if (!mayLeave()) return; setOpen(false); void logout() }} className={`${item} text-danger`}>
              <Icon path="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
              {t('profile.logout')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function Icon({ path }: { path: string }) {
  return (
    <svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  )
}
