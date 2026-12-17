import { useEffect, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, NavLink, useLocation } from 'react-router-dom'

import { LanguageMenu } from '../../components/LanguageMenu'
import { useAuth } from '../../lib/auth'

/** Header, page and footer of the public site (home, for coaches, download). */
export function SiteLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const { pathname, hash } = useLocation()
  const [open, setOpen] = useState(false)
  const [openedAt, setOpenedAt] = useState(pathname)
  // A new page closes the phone menu.
  if (openedAt !== pathname) { setOpenedAt(pathname); setOpen(false) }

  useEffect(() => {
    if (!hash) { window.scrollTo(0, 0); return }
    document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [pathname, hash])

  const links = [
    { to: '/#vezbaci', label: t('site.nav.athletes') },
    { to: '/za-trenere', label: t('site.nav.coaches') },
    { to: '/preuzmi', label: t('site.nav.download') },
    { to: '/#pitanja', label: t('site.nav.faq') },
  ]
  const account = me
    ? <Link to="/danas" className="site-btn site-btn--primary">{t('site.nav.openApp')}</Link>
    : <>
        <Link to="/prijava" className="site-btn site-btn--ghost">{t('site.nav.login')}</Link>
        <Link to="/registracija" className="site-btn site-btn--primary">{t('site.nav.signup')}</Link>
      </>

  return (
    <div className="site">
      <header className="site-header pt-safe">
        <div className="site-wrap flex h-16 items-center gap-6">
          <Link to="/" className="brand-wordmark site-logo" aria-label={t('site.nav.home')}>POMAK</Link>
          <nav className="site-nav" aria-label={t('site.nav.menu')}>
            {links.map((link) => (
              <NavLink key={link.to} to={link.to} className={({ isActive }) => `site-nav-link ${isActive && !link.to.includes('#') ? 'is-active' : ''}`}>{link.label}</NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <LanguageMenu />
            <div className="site-header-account">{account}</div>
            <button type="button" className="site-menu-button" aria-expanded={open} aria-controls="site-menu" aria-label={t('site.nav.menu')} onClick={() => setOpen((v) => !v)}>
              <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
                {open ? <path d="M6 6l12 12M18 6L6 18" /> : <path d="M4 7h16M4 12h16M4 17h16" />}
              </svg>
            </button>
          </div>
        </div>
        {open && (
          <div id="site-menu" className="site-menu">
            {links.map((link) => <Link key={link.to} to={link.to} className="site-menu-link" onClick={() => setOpen(false)}>{link.label}</Link>)}
            <div className="mt-3 grid gap-2">{account}</div>
          </div>
        )}
      </header>
      <main>{children}</main>
      <footer className="site-footer">
        <div className="site-wrap grid gap-10 py-14 md:grid-cols-[1.4fr_1fr_1fr]">
          <div>
            <span className="brand-wordmark">POMAK</span>
            <p className="mt-4 max-w-xs text-sm text-white/70">{t('site.footer.tagline')}</p>
          </div>
          <div>
            <p className="site-footer-title">{t('site.footer.product')}</p>
            <ul className="mt-3 grid gap-2 text-sm">
              {links.map((link) => <li key={link.to}><Link to={link.to} className="site-footer-link">{link.label}</Link></li>)}
            </ul>
          </div>
          <div>
            <p className="site-footer-title">{t('site.footer.account')}</p>
            <ul className="mt-3 grid gap-2 text-sm">
              <li><Link to="/prijava" className="site-footer-link">{t('site.nav.login')}</Link></li>
              <li><Link to="/registracija" className="site-footer-link">{t('site.nav.signup')}</Link></li>
            </ul>
          </div>
        </div>
        <div className="site-wrap border-t border-white/10 py-6 text-xs text-white/55">
          <p>{t('site.footer.credits')}</p>
          <p className="mt-1">© {new Date().getFullYear()} Pomak</p>
        </div>
      </footer>
    </div>
  )
}
