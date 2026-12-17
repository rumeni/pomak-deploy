import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import authPhoto from '../../assets/photos/auth.webp'
import trainingPhoto from '../../assets/photos/training.webp'
import coachPhoto from '../../assets/photos/coach.webp'
import cardTrainingPhoto from '../../assets/photos/card-training.webp'
import { Badge, ExerciseTile, NoteCard, Phone, TodayScreen, WeightCard } from './Mockups'
import { Layer, Stage } from './SiteStage'
import { SiteLayout } from './SiteLayout'
import { ClosingBand, DownloadPanel, Icon, PhotoHero, QrCard } from './SitePieces'
import { ANDROID_APK_URL, useNarrow } from './siteConfig'
import { icons } from './siteIcons'
import { usePageMeta } from './usePageMeta'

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
  const narrow = useNarrow()
  const tagline = t('common.tagline').split(/(?<=\.)\s+/).map((line) => line.replace(/\.$/, ''))
  usePageMeta(t('site.meta.home'), t('site.hero.lead'))

  return (
    <SiteLayout>
      <PhotoHero photo={authPhoto} className="site-hero--home">
        <div className="site-wrap site-hero-grid">
          <div className="site-hero-copy">
            <h1 className="site-display site-home-title">
              {tagline.map((line, i) => <span key={line} className="block site-intro-line" style={{ animationDelay: `${100 + i * 90}ms` }}>{line}</span>)}
            </h1>
            <p className="site-hero-lead site-intro-fade" style={{ animationDelay: '420ms' }}>{t('site.hero.lead')}</p>
            <div className="mt-9 flex flex-wrap gap-3 site-intro-fade" style={{ animationDelay: '520ms' }}>
              <Link to="/registracija" className="site-btn site-btn--action site-btn--lg">{t('site.hero.start')}</Link>
              {ANDROID_APK_URL
                ? <Link to="/preuzmi" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.android')}</Link>
                : <Link to="/prijava" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.browser')}</Link>}
            </div>
            <p className="mt-6 text-sm text-white/55 site-intro-fade" style={{ animationDelay: '600ms' }}>{t('site.hero.note')}</p>
          </div>
          {narrow ? (
            <Stage width={420} height={640} className="site-hero-stage">
              <Layer x={75} y={30} depth={6} delay={250}><Phone><TodayScreen /></Phone></Layer>
              <Layer x={295} y={80} width={125} depth={16} delay={560} tilt={4}><ExerciseTile start="bench-press-start" peak="bench-press-peak" name={t('site.mock.benchShort')} /></Layer>
              <Layer x={8} y={190} depth={24} delay={680} tilt={-4}><Badge icon={<Icon path={icons.flame} className="size-4" />} text={t('site.hero.chipStreak')} /></Layer>
              <Layer x={200} y={430} width={215} depth={20} delay={800} tilt={3}><WeightCard /></Layer>
            </Stage>
          ) : (
            <Stage width={660} height={640} className="site-hero-stage">
              <Layer x={195} y={30} depth={6} delay={250}><Phone><TodayScreen /></Phone></Layer>
              <Layer x={425} y={70} width={175} depth={16} delay={560} tilt={4}><ExerciseTile start="bench-press-start" peak="bench-press-peak" name={t('site.mock.bench')} /></Layer>
              <Layer x={35} y={200} depth={26} delay={660} tilt={-4}><Badge icon={<Icon path={icons.flame} className="size-4" />} text={t('site.hero.chipStreak')} /></Layer>
              <Layer x={425} y={350} width={225} depth={22} delay={760} tilt={3}><WeightCard /></Layer>
              <Layer x={10} y={420} width={230} depth={20} delay={860} tilt={-3}><NoteCard /></Layer>
            </Stage>
          )}
        </div>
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
