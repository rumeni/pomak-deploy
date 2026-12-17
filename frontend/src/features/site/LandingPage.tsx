import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import authPhoto from '../../assets/photos/auth.webp'
import nutritionPhoto from '../../assets/photos/nutrition.webp'
import progressPhoto from '../../assets/photos/progress.webp'
import todayPhoto from '../../assets/photos/today.webp'
import trainingPhoto from '../../assets/photos/training.webp'
import coachPhoto from '../../assets/photos/coach.webp'
import { REPDB_IMAGES } from '../training/exerciseIllustrations'
import { NutritionScreen, Phone, ProgressScreen, TodayScreen, WorkoutScreen } from './Mockups'
import { SiteLayout } from './SiteLayout'
import { ClosingBand, DownloadPanel, Icon, PhotoHero, QrCard, Steps } from './SitePieces'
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
            <button key={item.line} type="button" role="tab" id={`pomak-tab-${i}`} aria-selected={i === active} aria-controls="pomak-showcase"
              className="site-switch-line" onClick={() => pick(i)}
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
        <p className="site-hero-lead" aria-live="polite">{items[active].text}</p>
        <div className="mt-9 flex flex-wrap gap-3">
          <Link to="/registracija" className="site-btn site-btn--action site-btn--lg">{t('site.hero.start')}</Link>
          {ANDROID_APK_URL
            ? <Link to="/preuzmi" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.android')}</Link>
            : <Link to="/prijava" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.browser')}</Link>}
        </div>
        <p className="mt-6 text-sm text-white/55">{t('site.hero.note')}</p>
      </div>
      <div className="site-hero-art" id="pomak-showcase" role="tabpanel" aria-labelledby={`pomak-tab-${active}`}>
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

/** A strip of real exercise illustrations from the library; a tile shows the other position on hover. */
function ExerciseStrip() {
  const { t } = useTranslation()
  const track = useRef<HTMLDivElement>(null)
  const raw: unknown = t('site.library.ex', { returnObjects: true })
  const names = raw && typeof raw === 'object' ? (raw as Record<string, string>) : {}
  const slide = (direction: 1 | -1) => {
    const el = track.current
    if (!el) return
    el.scrollBy({ left: direction * el.clientWidth * 0.8, behavior: 'smooth' })
  }
  return (
    <section id="vezbaci" className="site-section site-anchor">
      <div className="site-wrap site-library-head">
        <div className="max-w-2xl">
          <h2 className="site-h2">{t('site.library.title')}</h2>
          <p className="site-lead">{t('site.training.text')}</p>
        </div>
        <div className="site-library-nav">
          <button type="button" className="site-round" aria-label={t('site.library.prev')} onClick={() => slide(-1)}><Icon path="M15 6l-6 6 6 6" /></button>
          <button type="button" className="site-round" aria-label={t('site.library.next')} onClick={() => slide(1)}><Icon path="M9 6l6 6-6 6" /></button>
        </div>
      </div>
      <div className="site-library-track" ref={track}>
        {Object.entries(names).map(([slug, name]) => {
          const [start, peak] = REPDB_IMAGES[slug] ?? []
          if (!peak) return null
          return (
            <figure key={slug} className="site-exercise">
              <div className="site-exercise-art">
                <img src={`/exercises/repdb/${peak}.webp`} alt="" loading="lazy" decoding="async" />
                <img src={`/exercises/repdb/${start}.webp`} alt="" loading="lazy" decoding="async" className="site-exercise-alt" />
              </div>
              <figcaption>{name}</figcaption>
            </figure>
          )
        })}
      </div>
      <div className="site-wrap">
        <ul className="site-facts">
          {[t('site.training.p2'), t('site.training.p3')].map((point) => (
            <li key={point}><Icon path={icons.check} className="size-4 text-accent" />{point}</li>
          ))}
        </ul>
      </div>
    </section>
  )
}

function PhotoCard({ photo, title, text, points }: { photo: string; title: string; text: string; points: string[] }) {
  return (
    <article className="site-photo-card">
      <img src={photo} alt="" loading="lazy" decoding="async" />
      <div className="site-photo-card-body">
        <h3 className="site-h3">{title}</h3>
        <p className="mt-3 text-white/75">{text}</p>
        <ul className="mt-6 grid gap-2.5">
          {points.map((point) => (
            <li key={point} className="flex items-start gap-2.5 text-white/90"><Icon path={icons.check} className="mt-0.5 size-4 shrink-0 text-[#5fe3a8]" />{point}</li>
          ))}
        </ul>
      </div>
    </article>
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

      <ExerciseStrip />

      <section className="site-section !pt-0">
        <div className="site-wrap site-duo">
          <PhotoCard photo={nutritionPhoto} title={t('site.nutrition.title')} text={t('site.nutrition.text')}
            points={[t('site.nutrition.p1'), t('site.nutrition.p2'), t('site.nutrition.p3')]} />
          <PhotoCard photo={progressPhoto} title={t('site.progress.title')} text={t('site.progress.text')}
            points={[t('site.progress.p1'), t('site.progress.p2'), t('site.progress.p3')]} />
        </div>
      </section>

      <section className="site-band">
        <img className="site-band-photo" src={todayPhoto} alt="" loading="lazy" decoding="async" />
        <div className="site-wrap site-offline">
          <div>
            <h2 className="site-display">{t('site.offline.title')}</h2>
            <p className="mt-5 max-w-xl text-lg text-white/75">{t('site.offline.text')}</p>
          </div>
          <div className="site-sync" aria-hidden>
            <span className="site-chip site-chip--static">
              <span className="site-chip-icon site-chip-icon--muted"><Icon path={icons.offline} className="size-4" /></span>
              <span className="text-[13px] font-semibold">{t('site.offline.queued')}</span>
            </span>
            <span className="site-sync-line" />
            <span className="site-chip site-chip--static">
              <span className="site-chip-icon"><Icon path={icons.check} className="size-4" /></span>
              <span className="text-[13px] font-semibold">{t('site.offline.sent')}</span>
            </span>
          </div>
        </div>
      </section>

      <section className="site-section site-coach">
        <img className="site-coach-photo" src={coachPhoto} alt="" loading="lazy" decoding="async" />
        <span className="topo-layer" aria-hidden />
        <div className="site-wrap site-coach-grid">
          <div>
            <h2 className="site-h2 text-white">{t('site.coach.title')}</h2>
            <p className="site-lead !text-white/70">{t('site.coach.lead')}</p>
            <Steps tone="dark" steps={(['s1', 's2', 's3'] as const).map((s) => ({ title: t(`site.coach.${s}`), text: t(`site.coach.${s}Text`) }))} />
            <Link to="/za-trenere" className="site-btn site-btn--glass mt-10">{t('site.coach.forCoaches')}</Link>
          </div>
          <div className="site-coach-art"><Phone><TodayScreen /></Phone></div>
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

      <section id="pitanja" className="site-section site-section--tint site-anchor">
        <div className="site-wrap site-faq-grid">
          <h2 className="site-h2">{t('site.faq.title')}</h2>
          <div className="site-faq-list">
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

      <ClosingBand photo={trainingPhoto} title={t('site.closing.title')} text={t('site.closing.text')} cta={t('site.hero.start')} to="/registracija" />
    </SiteLayout>
  )
}
