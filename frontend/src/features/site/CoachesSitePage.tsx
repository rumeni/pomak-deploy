import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { CoachScreen, Phone, TodayScreen } from './Mockups'
import { SiteLayout } from './SiteLayout'
import { usePageMeta } from './usePageMeta'

const featureIcons = [
  'M9 11a4 4 0 100-8 4 4 0 000 8zM2 21a7 7 0 0114 0M17 11a3 3 0 100-6M22 21a6 6 0 00-5-5.9',
  'M4 9v6M8 7v10M16 7v10M20 9v6M8 12h8',
  'M7 3v8a2 2 0 002 2v8M11 3v8M7 7h4M16 3c-2 2-2 6 0 8v10',
  'M7 3v4M17 3v4M4 9h16M5 5h14v15H5z',
  'M12 2l2.9 6.1 6.6.8-4.9 4.6 1.3 6.5L12 16.8 6.1 20l1.3-6.5L2.5 8.9l6.6-.8z',
  'M4 5h16v11H8l-4 4z',
]

export function CoachesSitePage() {
  const { t } = useTranslation()
  usePageMeta(t('site.meta.coaches'), t('site.coaches.lead'))
  return (
    <SiteLayout>
      <section className="site-hero">
        <span className="topo-layer" aria-hidden />
        <div className="site-wrap site-hero-grid">
          <div className="site-hero-copy">
            <h1 className="site-hero-title">{t('site.coaches.title')}</h1>
            <p className="site-hero-lead">{t('site.coaches.lead')}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/registracija?nalog=trener" className="site-btn site-btn--mint site-btn--lg">{t('site.coaches.cta')}</Link>
              <Link to="/prijava" className="site-btn site-btn--glass site-btn--lg">{t('site.nav.login')}</Link>
            </div>
          </div>
          <div className="site-hero-art">
            <Phone className="site-phone--back"><TodayScreen /></Phone>
            <Phone className="site-phone--front"><CoachScreen /></Phone>
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-wrap">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[1, 2, 3, 4, 5, 6].map((n, i) => (
              <div key={n} className="site-card">
                <span className="grid size-11 place-items-center rounded-2xl bg-brand-soft text-brand-dark" aria-hidden>
                  <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={featureIcons[i]} /></svg>
                </span>
                <h2 className="mt-4 text-lg font-semibold">{t(`site.coaches.f${n}`)}</h2>
                <p className="mt-1 text-muted">{t(`site.coaches.f${n}Text`)}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section site-section--tint">
        <div className="site-wrap">
          <div className="site-intro"><h2 className="site-h2">{t('site.coaches.stepsTitle')}</h2></div>
          <ol className="site-steps">
            {(['s1', 's2', 's3'] as const).map((step, i) => (
              <li key={step} className="site-card">
                <span className="site-step-number" aria-hidden>{i + 1}</span>
                <h3 className="mt-4 text-lg font-semibold">{t(`site.coaches.${step}`)}</h3>
                <p className="mt-1 text-muted">{t(`site.coaches.${step}Text`)}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="site-section">
        <div className="site-wrap">
          <div className="site-closing">
            <span className="topo-layer" aria-hidden />
            <h2 className="font-display text-3xl md:text-5xl">{t('site.coaches.clientsTitle')}</h2>
            <p className="mt-3 max-w-2xl text-white/75">{t('site.coaches.clientsText')}</p>
            <Link to="/registracija?nalog=trener" className="site-btn site-btn--mint site-btn--lg mt-8">{t('site.coaches.cta')}</Link>
          </div>
        </div>
      </section>
    </SiteLayout>
  )
}
