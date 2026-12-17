import { useEffect, useState, type CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import authPhoto from '../../assets/photos/auth.webp'
import trainingPhoto from '../../assets/photos/training.webp'
import coachPhoto from '../../assets/photos/coach.webp'
import cardTrainingPhoto from '../../assets/photos/card-training.webp'
import { NutritionScreen, Phone, ProgressScreen, WorkoutScreen } from './Mockups'
import { SiteLayout } from './SiteLayout'
import { ClosingBand, DownloadPanel, Icon, PhotoHero, QrCard } from './SitePieces'
import { ANDROID_APK_URL } from './siteConfig'
import { icons } from './siteIcons'
import { usePageMeta } from './usePageMeta'

const ADVANCE_MS = 6000

/**
 * The hero: the tagline's three lines are the switch. Each one shows its screen in the phone and
 * its own line of text; they advance on their own until the visitor picks one.
 */
function Showcase() {
  const { t } = useTranslation()
  const [active, setActive] = useState(0)
  const [auto, setAuto] = useState(() => !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    if (!auto) return
    const id = window.setTimeout(() => setActive((i) => (i + 1) % 3), ADVANCE_MS)
    return () => window.clearTimeout(id)
  }, [active, auto])

  const items = [
    { line: t('site.hero.line1'), text: t('site.hero.text1'), screen: <WorkoutScreen />,
      chips: [{ icon: icons.trophy, title: t('site.hero.chipRecord'), value: t('site.hero.chipRecordValue') }, { icon: icons.check, title: t('site.hero.chipSaved') }] },
    { line: t('site.hero.line2'), text: t('site.hero.text2'), screen: <NutritionScreen />,
      chips: [{ icon: icons.scan, title: t('site.hero.chipScan'), value: t('site.hero.chipScanValue') }] },
    { line: t('site.hero.line3'), text: t('site.hero.text3'), screen: <ProgressScreen />,
      chips: [{ icon: icons.flame, title: t('site.hero.chipStreak') }, { icon: icons.trend, title: t('site.hero.chipWeight') }] },
  ]
  const pick = (i: number) => { setAuto(false); setActive(i) }

  return (
    <div className="site-wrap site-hero-grid">
      <div className="site-hero-copy">
        <h1 className="sr-only">{t('common.tagline')}</h1>
        <div className="site-switch" role="tablist" aria-label={t('common.tagline')}>
          {items.map((item, i) => (
            <button key={item.line} type="button" role="tab" style={{ animationDelay: `${120 + i * 90}ms` }} id={`pomak-tab-${i}`} aria-selected={i === active} aria-controls="pomak-showcase"
              className="site-switch-line site-intro-line" onClick={() => pick(i)}
              onKeyDown={(event) => {
                if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
                event.preventDefault()
                const next = (i + (event.key === 'ArrowDown' ? 1 : 2)) % 3
                pick(next)
                document.getElementById(`pomak-tab-${next}`)?.focus()
              }}>
              {item.line}
              {i === active && auto && <span key={active} className="site-switch-timer" style={{ animationDuration: `${ADVANCE_MS}ms` }} aria-hidden />}
            </button>
          ))}
        </div>
        <p className="site-hero-lead site-intro-fade" style={{ animationDelay: '420ms' }} aria-live="polite">{items[active].text}</p>
        <div className="mt-9 flex flex-wrap gap-3 site-intro-fade" style={{ animationDelay: '520ms' }}>
          <Link to="/registracija" className="site-btn site-btn--action site-btn--lg">{t('site.hero.start')}</Link>
          {ANDROID_APK_URL
            ? <Link to="/preuzmi" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.android')}</Link>
            : <Link to="/prijava" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.browser')}</Link>}
        </div>
        <p className="mt-6 text-sm text-white/55 site-intro-fade" style={{ animationDelay: '600ms' }}>{t('site.hero.note')}</p>
      </div>
      <div className="site-hero-art site-intro-phone" id="pomak-showcase" role="tabpanel" aria-labelledby={`pomak-tab-${active}`}>
        <Phone className="site-showcase-phone">
          {items.map((item, i) => (
            <div key={item.line} className={`site-screen ${i === active ? 'is-active' : ''}`}>{item.screen}</div>
          ))}
        </Phone>
        <div className="site-chips" key={active} aria-hidden>
          {items[active].chips.map((chip, i) => (
            <span key={chip.title} className={`site-chip site-chip--${i}`}>
              <span className="site-chip-icon"><Icon path={chip.icon} className="size-4" /></span>
              <span>
                <span className="block text-[13px] font-semibold leading-tight">{chip.title}</span>
                {chip.value && <span className="block text-xs text-muted">{chip.value}</span>}
              </span>
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * Offline in one picture: three sets wait on the phone while there is no signal, then go out
 * one after another once it returns. Loops quietly; static (all sent) with reduced motion.
 */
function SyncDemo() {
  const { t } = useTranslation()
  const sets = [[60, 10], [65, 8], [65, 8]] as const
  return (
    <div className="site-sync app-card" aria-hidden>
      <div className="site-sync-head">
        <span className="font-semibold">{t('site.mock.bench')}</span>
        <span className="site-sync-signal">
          <span className="site-sync-off"><Icon path={icons.offline} className="size-3.5" />{t('site.offline.noSignal')}</span>
          <span className="site-sync-on"><span className="site-sync-dot" />{t('site.offline.online')}</span>
        </span>
      </div>
      <div className="mt-3 grid gap-2">
        {sets.map(([kg, reps], i) => (
          <div key={i} className="site-sync-row" style={{ '--sync-i': i } as CSSProperties}>
            <span className="text-muted">{t('site.offline.setOf', { n: i + 1 })}</span>
            <span className="font-semibold tabular-nums">{kg} kg × {reps}</span>
            <span className="site-sync-state">
              <span className="site-sync-pending">{t('site.offline.pending')}</span>
              <span className="site-sync-done"><Icon path={icons.check} className="size-3.5" />{t('site.offline.done')}</span>
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function LandingPage() {
  const { t } = useTranslation()
  usePageMeta(t('site.meta.home'), t('site.hero.lead'))

  return (
    <SiteLayout>
      <PhotoHero photo={authPhoto} className="site-hero--home">
        <Showcase />
      </PhotoHero>

      <section className="site-section">
        <div className="site-wrap">
          <h2 className="site-h2">{t('site.paths.title')}</h2>
          <div className="site-paths">
            <Link to="/za-vezbace" className="site-path">
              <img src={trainingPhoto} alt="" loading="lazy" decoding="async" />
              <span className="site-path-body">
                <span className="site-h3 block">{t('site.paths.athletes')}</span>
                <span className="mt-3 block max-w-sm text-white/75">{t('site.paths.athletesText')}</span>
                <span className="site-path-cta">{t('site.paths.athletesCta')}<Icon path="M5 12h14M13 6l6 6-6 6" className="size-5" /></span>
              </span>
            </Link>
            <Link to="/za-trenere" className="site-path">
              <img src={coachPhoto} alt="" loading="lazy" decoding="async" />
              <span className="site-path-body">
                <span className="site-h3 block">{t('site.paths.coaches')}</span>
                <span className="mt-3 block max-w-sm text-white/75">{t('site.paths.coachesText')}</span>
                <span className="site-path-cta">{t('site.paths.coachesCta')}<Icon path="M5 12h14M13 6l6 6-6 6" className="size-5" /></span>
              </span>
            </Link>
          </div>
        </div>
      </section>

      <section className="site-section !pt-0">
        <div className="site-wrap site-offline">
          <div>
            <span className="site-offline-icon" aria-hidden><Icon path={icons.offline} className="size-7" /></span>
            <h2 className="site-h2 mt-6">{t('site.offline.title')}</h2>
            <p className="site-lead">{t('site.offline.text')}</p>
          </div>
          <SyncDemo />
        </div>
      </section>

      <section id="preuzmi" className="site-section site-anchor">
        <div className="site-wrap site-download-grid">
          <div>
            <h2 className="site-h2">{t('site.download.title')}</h2>
            <p className="site-lead">{ANDROID_APK_URL ? t('site.download.lead') : t('site.download.leadSoon')}</p>
            <div className="mt-10"><DownloadPanel /></div>
          </div>
          <div className="site-download-aside"><QrCard /></div>
        </div>
      </section>

      <ClosingBand photo={cardTrainingPhoto} title={t('site.closing.title')} text={t('site.closing.text')} cta={t('site.hero.start')} to="/registracija" />
    </SiteLayout>
  )
}
