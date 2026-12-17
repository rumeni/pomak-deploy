import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { DownloadCards } from './DownloadCards'
import { NutritionScreen, Phone, ProgressScreen, TodayScreen, WorkoutScreen } from './Mockups'
import { SiteLayout } from './SiteLayout'
import { usePageMeta } from './usePageMeta'
import { ANDROID_APK_URL } from './siteConfig'

/** One feature: text on one side, its screen on the other (sides alternate on wide screens). */
function Feature({ id, title, text, points, screen, flip = false }: { id: string; title: string; text: string; points: string[]; screen: ReactNode; flip?: boolean }) {
  return (
    <div className={`site-feature ${flip ? 'site-feature--flip' : ''}`} aria-labelledby={`${id}-title`} role="group">
      <div className="site-feature-text">
        <h3 id={`${id}-title`} className="font-display text-3xl leading-tight md:text-4xl">{title}</h3>
        <p className="mt-4 text-lg text-muted">{text}</p>
        <ul className="mt-6 grid gap-3">
          {points.map((point) => (
            <li key={point} className="flex items-start gap-3">
              <span className="mt-1 grid size-5 shrink-0 place-items-center rounded-full bg-brand-soft text-brand-dark" aria-hidden>
                <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="m5 12 4 4L19 6" /></svg>
              </span>
              <span>{point}</span>
            </li>
          ))}
        </ul>
      </div>
      <div className="site-feature-art">{screen}</div>
    </div>
  )
}

export function LandingPage() {
  const { t } = useTranslation()
  usePageMeta(t('site.meta.home'), t('site.hero.lead'))
  const tagline = t('common.tagline').split(/(?<=\.)\s+/).map((line) => line.replace(/\.$/, ''))

  return (
    <SiteLayout>
      <section className="site-hero">
        <span className="topo-layer" aria-hidden />
        <div className="site-wrap site-hero-grid">
          <div className="site-hero-copy">
            <h1 className="site-hero-title">
              {tagline.map((line) => <span key={line} className="block">{line}</span>)}
            </h1>
            <p className="site-hero-lead">{t('site.hero.lead')}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/registracija" className="site-btn site-btn--mint site-btn--lg">{t('site.hero.start')}</Link>
              {ANDROID_APK_URL
                ? <Link to="/preuzmi" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.android')}</Link>
                : <Link to="/prijava" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.browser')}</Link>}
            </div>
            <p className="mt-5 text-sm text-white/60">{t('site.hero.note')}</p>
          </div>
          <div className="site-hero-art">
            <Phone className="site-phone--back"><WorkoutScreen /></Phone>
            <Phone className="site-phone--front"><TodayScreen /></Phone>
          </div>
        </div>
      </section>

      <section id="vezbaci" className="site-section">
        <div className="site-wrap">
          <div className="site-intro">
            <h2 className="site-h2">{t('site.athletes.title')}</h2>
            <p className="site-lead">{t('site.athletes.lead')}</p>
          </div>
          <div className="mt-16 grid gap-24">
            <Feature id="trening" title={t('site.training.title')} text={t('site.training.text')}
              points={[t('site.training.p1'), t('site.training.p2'), t('site.training.p3')]}
              screen={<Phone><WorkoutScreen /></Phone>} />
            <Feature id="ishrana" flip title={t('site.nutrition.title')} text={t('site.nutrition.text')}
              points={[t('site.nutrition.p1'), t('site.nutrition.p2'), t('site.nutrition.p3')]}
              screen={<Phone><NutritionScreen /></Phone>} />
            <Feature id="napredak" title={t('site.progress.title')} text={t('site.progress.text')}
              points={[t('site.progress.p1'), t('site.progress.p2'), t('site.progress.p3')]}
              screen={<Phone><ProgressScreen /></Phone>} />
          </div>
        </div>
      </section>

      <section className="site-section !pt-0">
        <div className="site-wrap">
          <div className="site-offline">
            <span className="site-offline-icon" aria-hidden>
              <svg viewBox="0 0 24 24" className="size-7" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
                <path d="M2 8.8a15 15 0 0120 0M5 12.6a10 10 0 0114 0M8.5 16.4a5 5 0 017 0M12 20h.01M3 3l18 18" />
              </svg>
            </span>
            <div>
              <h2 className="font-display text-2xl md:text-3xl">{t('site.offline.title')}</h2>
              <p className="mt-2 max-w-2xl text-muted">{t('site.offline.text')}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="site-section site-section--tint">
        <div className="site-wrap">
          <div className="site-intro">
            <h2 className="site-h2">{t('site.coach.title')}</h2>
            <p className="site-lead">{t('site.coach.lead')}</p>
          </div>
          <ol className="site-steps">
            {(['s1', 's2', 's3'] as const).map((step, i) => (
              <li key={step} className="site-card">
                <span className="site-step-number" aria-hidden>{i + 1}</span>
                <h3 className="mt-4 text-lg font-semibold">{t(`site.coach.${step}`)}</h3>
                <p className="mt-1 text-muted">{t(`site.coach.${step}Text`)}</p>
              </li>
            ))}
          </ol>
          <div className="site-teaser">
            <div>
              <h3 className="font-display text-2xl md:text-3xl">{t('site.teaser.title')}</h3>
              <p className="mt-2 max-w-xl text-white/75">{t('site.teaser.text')}</p>
            </div>
            <Link to="/za-trenere" className="site-btn site-btn--mint shrink-0">{t('site.teaser.cta')}</Link>
          </div>
        </div>
      </section>

      <section id="preuzmi" className="site-section">
        <div className="site-wrap">
          <div className="site-intro">
            <h2 className="site-h2">{t('site.download.title')}</h2>
            <p className="site-lead">{ANDROID_APK_URL ? t('site.download.lead') : t('site.download.leadSoon')}</p>
          </div>
          <div className="mt-12"><DownloadCards /></div>
        </div>
      </section>

      <section id="pitanja" className="site-section site-section--tint">
        <div className="site-wrap site-faq-grid">
          <h2 className="site-h2">{t('site.faq.title')}</h2>
          <div className="grid gap-3">
            {/* The Google Play question only makes sense once the APK is offered here. */}
            {[1, 2, 3, 4, ...(ANDROID_APK_URL ? [5] : []), 6].map((n) => (
              <details key={n} className="site-faq">
                <summary>{t(`site.faq.q${n}`)}</summary>
                <p>{t(`site.faq.a${n}`)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="site-section">
        <div className="site-wrap">
          <div className="site-closing">
            <span className="topo-layer" aria-hidden />
            <h2 className="font-display text-3xl md:text-5xl">{t('site.closing.title')}</h2>
            <p className="mt-3 max-w-xl text-white/75">{t('site.closing.text')}</p>
            <Link to="/registracija" className="site-btn site-btn--mint site-btn--lg mt-8">{t('site.hero.start')}</Link>
          </div>
        </div>
      </section>
    </SiteLayout>
  )
}
