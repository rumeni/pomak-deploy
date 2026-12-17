import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'

import { LanguageMenu } from '../../components/LanguageMenu'
import { useAuth } from '../../lib/auth'

/** Scrolls to a section of the page; its scroll margin keeps the heading below the header. */
function scrollToSection(id: string, smooth: boolean) {
  const target = document.getElementById(id)
  if (!target) return
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  target.scrollIntoView({ behavior: smooth && !reduce ? 'smooth' : 'auto', block: 'start' })
}

/**
 * Header, page and footer of the public site. Every site page opens on a dark photo hero, so the
 * header starts transparent with light text and turns into a solid bar once the page scrolls.
 */
export function SiteLayout({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const { pathname, hash } = useLocation()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [openedAt, setOpenedAt] = useState(pathname + hash)
  // Any navigation closes the phone menu.
  if (openedAt !== pathname + hash) { setOpenedAt(pathname + hash); setOpen(false) }

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // A new page starts at the top, or at the section its link names.
  useEffect(() => {
    if (hash) requestAnimationFrame(() => scrollToSection(hash.slice(1), false))
    else window.scrollTo(0, 0)
  }, [pathname, hash])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = '' }
  }, [open])

  // Logged in, `/` opens the app (Today), so the site's own home is /o-pomaku.
  const home = me ? '/o-pomaku' : '/'
  const links = [
    { to: home, section: 'vezbaci', label: t('site.nav.athletes') },
    { to: '/za-trenere', label: t('site.nav.coaches') },
    { to: '/preuzmi', label: t('site.nav.download') },
    { to: home, section: 'pitanja', label: t('site.nav.faq') },
  ]
  type SiteLink = (typeof links)[number]
  const href = (link: SiteLink) => (link.section ? `${link.to}#${link.section}` : link.to)
  // A section on the page already open glides there; anything else is a normal navigation.
  const follow = (link: SiteLink) => (event: MouseEvent) => {
    setOpen(false)
    if (!link.section || pathname !== link.to) return
    event.preventDefault()
    if (hash !== `#${link.section}`) navigate({ hash: link.section }, { replace: true, preventScrollReset: true })
    scrollToSection(link.section, true)
  }
  const isCurrent = (link: SiteLink) => !link.section && pathname === link.to

  const account = me
    ? <Link to="/danas" className="site-btn site-btn--action">{t('site.nav.openApp')}</Link>
    : <>
        <Link to="/prijava" className="site-btn site-btn--quiet">{t('site.nav.login')}</Link>
        <Link to="/registracija" className="site-btn site-btn--action">{t('site.nav.signup')}</Link>
      </>

  return (
    <div className="site">
      <header className={`site-header pt-safe ${scrolled || open ? 'is-solid' : ''}`}>
        <div className="site-wrap flex h-16 items-center gap-6 md:h-[72px]">
          <Link to={home} className="brand-wordmark site-logo" aria-label={t('site.nav.home')}>POMAK</Link>
          <nav className="site-nav" aria-label={t('site.nav.menu')}>
            {links.map((link) => (
              <Link key={href(link)} to={href(link)} onClick={follow(link)} aria-current={isCurrent(link) ? 'page' : undefined}
                className={`site-nav-link ${isCurrent(link) ? 'is-active' : ''}`}>{link.label}</Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <LanguageMenu />
            <div className="site-header-account">{account}</div>
            <button type="button" className="site-menu-button" aria-expanded={open} aria-controls="site-menu" aria-label={t('site.nav.menu')} onClick={() => setOpen((v) => !v)}>
              <span className={`site-burger ${open ? 'is-open' : ''}`} aria-hidden><span /><span /></span>
            </button>
          </div>
        </div>
      </header>
      {open && (
        <div id="site-menu" className="site-menu">
          <span className="topo-layer" aria-hidden />
          <nav className="flex flex-col" aria-label={t('site.nav.menu')}>
            {links.map((link) => (
              <Link key={href(link)} to={href(link)} onClick={follow(link)} className="site-menu-link">{link.label}</Link>
            ))}
          </nav>
          <div className="site-menu-account">{account}</div>
        </div>
      )}
      <main>{children}</main>
      <footer className="site-footer">
        <div className="site-wrap grid gap-10 py-16 md:grid-cols-[1.6fr_1fr_1fr]">
          <div>
            <span className="brand-wordmark">POMAK</span>
            <p className="mt-4 max-w-xs text-white/65">{t('site.footer.tagline')}</p>
          </div>
          <div>
            <p className="site-footer-title">{t('site.footer.product')}</p>
            <ul className="mt-4 grid gap-2.5">
              {links.map((link) => <li key={href(link)}><Link to={href(link)} onClick={follow(link)} className="site-footer-link">{link.label}</Link></li>)}
            </ul>
          </div>
          <div>
            <p className="site-footer-title">{t('site.footer.account')}</p>
            <ul className="mt-4 grid gap-2.5">
              <li><Link to="/prijava" className="site-footer-link">{t('site.nav.login')}</Link></li>
              <li><Link to="/registracija" className="site-footer-link">{t('site.nav.signup')}</Link></li>
            </ul>
          </div>
        </div>
        <div className="site-wrap border-t border-white/10 py-6 text-xs text-white/50">
          <p>{t('site.footer.credits')}</p>
          <p className="mt-1">© {new Date().getFullYear()} Pomak</p>
        </div>
      </footer>
    </div>
  )
}
