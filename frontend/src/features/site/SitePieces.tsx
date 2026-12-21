import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { useAuth } from '../../lib/auth'
import { appHome, qrModules, qrPath } from '../coach/workspace'
import { ANDROID_APK_URL } from './siteConfig'
import { icons } from './siteIcons'

/** A dark hero over a darkened gym photo; the header floats over it. */
export function PhotoHero({ photo, narrowPhoto, children, className = '' }: { photo: string; narrowPhoto?: string; children: ReactNode; className?: string }) {
  const img = <img className="site-hero-photo" src={photo} alt="" decoding="async" fetchPriority="high" />
  return (
    <section className={`site-hero ${className}`}>
      {/* A phone shows only the middle of a wide photo (the hero is tall): a crop of it at the same sharpness. */}
      {narrowPhoto ? <picture><source media="(max-width: 639px)" srcSet={narrowPhoto} />{img}</picture> : img}
      <span className="topo-layer" aria-hidden />
      {children}
      {/* The hero ends on a contour, like the lines behind it, instead of a straight cut. */}
      <svg className="site-hero-edge" viewBox="0 0 1440 100" preserveAspectRatio="none" aria-hidden>
        <path className="site-hero-edge-line" d="M0 30 C 240 0, 520 78, 840 46 S 1290 -4, 1440 20" />
        <path className="site-hero-edge-line site-hero-edge-line--soft" d="M0 46 C 250 18, 540 92, 850 62 S 1300 14, 1440 36" />
        <path className="site-hero-edge-fill" d="M0 62 C 260 34, 560 104, 860 76 S 1310 30, 1440 50 V100 H0 Z" />
      </svg>
    </section>
  )
}

/**
 * The hero's main buttons: create an account and log in (or download), or, for someone already
 * signed in, the way back into the app.
 */
export function HeroActions({ className = '', style }: { className?: string; style?: CSSProperties }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  return (
    <div className={`mt-9 flex flex-wrap gap-3 ${className}`} style={style}>
      {me ? <Link to={appHome(me)} className="site-btn site-btn--action site-btn--lg">{t('site.nav.openApp')}</Link> : (
        <>
          <Link to="/registracija" className="site-btn site-btn--action site-btn--lg">{t('site.hero.start')}</Link>
          {ANDROID_APK_URL
            ? <Link to="/preuzmi" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.android')}</Link>
            : <Link to="/prijava" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.login')}</Link>}
        </>
      )}
    </div>
  )
}

/** Steps that happen in order, joined by a line (down on phones, across on wide screens). */
export function Steps({ steps, tone = 'light' }: { steps: { title: string; text: string }[]; tone?: 'light' | 'dark' }) {
  return (
    <ol className={`site-steps site-steps--${tone}`}>
      {steps.map((step, i) => (
        <li key={step.title} className="site-step">
          <span className="site-step-dot" aria-hidden>{i + 1}</span>
          <div>
            <h3 className="site-step-title">{step.title}</h3>
            <p className="site-step-text">{step.text}</p>
          </div>
        </li>
      ))}
    </ol>
  )
}

export function Icon({ path, className = 'size-6' }: { path: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={path} />
    </svg>
  )
}

/** The page address as a QR code, so a desktop visitor can carry Pomak over to the phone. */
export function QrCard() {
  const { t } = useTranslation()
  const [modules, setModules] = useState<boolean[][] | null>(null)
  const card = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let alive = true
    let started = false
    const load = () => {
      if (!alive || started) return
      started = true
      void qrModules(window.location.origin).then((m) => { if (alive) setModules(m) }, () => { if (alive) setModules([]) })
    }
    // The QR encoder is a large optional chunk. Do not download it for a visitor who
    // never reaches the download strip. The dedicated download page uses the same card.
    const el = card.current
    let observer: IntersectionObserver | undefined
    if (el && typeof IntersectionObserver !== 'undefined') {
      observer = new IntersectionObserver((entries) => {
        if (!alive || !entries.some((entry) => entry.isIntersecting)) return
        observer?.disconnect()
        load()
      }, { rootMargin: '240px' })
      observer.observe(el)
    } else load()
    return () => { alive = false; observer?.disconnect() }
  }, [])
  if (modules && modules.length === 0) return null
  const size = (modules?.length ?? 25) + 4
  return (
    <div ref={card} className="site-qr">
      <div className="site-qr-code">
        {modules
          ? <svg viewBox={`0 0 ${size} ${size}`} className="size-full" shapeRendering="crispEdges" role="img" aria-label={t('site.download.qrTitle')}><path d={qrPath(modules)} fill="#0f1a14" /></svg>
          : <span className="block size-full animate-pulse rounded-xl bg-[#e3ebe6]" />}
      </div>
      <div>
        <p className="font-semibold">{t('site.download.qrTitle')}</p>
        <p className="mt-1 text-sm text-muted">{t('site.download.qrText')}</p>
      </div>
    </div>
  )
}

/** Android, iPhone and desktop in one panel: how to get Pomak on each, with steps when asked. */
export function DownloadPanel({ withSteps = false }: { withSteps?: boolean }) {
  const { t } = useTranslation()
  const rows = [
    {
      icon: icons.android, title: t('site.download.android'),
      text: ANDROID_APK_URL ? t('site.download.androidText') : t('site.download.androidSoon'),
      action: ANDROID_APK_URL
        ? <a href={ANDROID_APK_URL} className="site-btn site-btn--brand" download>{t('site.download.androidCta')}</a>
        : <Link to="/prijava" className="site-btn site-btn--outline">{t('site.download.webCta')}</Link>,
      steps: ANDROID_APK_URL ? [t('site.install.a1'), t('site.install.a2'), t('site.install.a3'), t('site.install.a4')] : null,
      note: ANDROID_APK_URL ? t('site.install.androidNote') : null,
    },
    {
      icon: icons.ios, title: t('site.download.ios'), text: t('site.download.iosText'),
      action: <Link to="/prijava" className="site-btn site-btn--outline">{t('site.download.webCta')}</Link>,
      steps: [t('site.install.i1'), t('site.install.i2'), t('site.install.i3')], note: null,
    },
    {
      icon: icons.web, title: t('site.download.web'), text: t('site.download.webText'),
      action: <Link to="/prijava" className="site-btn site-btn--outline">{t('site.download.webCta')}</Link>,
      steps: [t('site.install.w1'), t('site.install.w2')], note: null,
    },
  ]
  return (
    <div className="site-platforms">
      {rows.map((row) => (
        <div key={row.title} className="site-platform">
          <span className="site-platform-icon"><Icon path={row.icon} /></span>
          <div className="min-w-0 flex-1">
            <h3 className="text-lg font-semibold">{row.title}</h3>
            <p className="mt-1 text-muted">{row.text}</p>
            {withSteps && row.steps && (
              <ol className="site-platform-steps">
                {row.steps.map((step) => <li key={step}>{step}</li>)}
              </ol>
            )}
            {withSteps && row.note && <p className="mt-3 text-sm text-muted">{row.note}</p>}
          </div>
          <div className="site-platform-action">{row.action}</div>
        </div>
      ))}
    </div>
  )
}

/** A closing band over a photo: one line and the one action that matters. */
export function ClosingBand({ photo, title, text, cta, to }: { photo: string; title: string; text: string; cta: string; to: string }) {
  return (
    <section className="site-band site-band--closing">
      <img className="site-band-photo" src={photo} alt="" loading="lazy" decoding="async" />
      <div className="site-wrap relative">
        <h2 className="site-display max-w-3xl">{title}</h2>
        <p className="mt-5 max-w-xl text-lg text-white/75">{text}</p>
        <Link to={to} className="site-btn site-btn--action site-btn--lg mt-9">{cta}</Link>
      </div>
    </section>
  )
}
