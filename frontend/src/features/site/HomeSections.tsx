import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import coachPhoto from '../../assets/photos/coach.webp'
import trainingPhoto from '../../assets/photos/training.webp'
import { ChatScreen, Phone, ProgressScreen, TodayScreen, WorkoutScreen } from './Mockups'
import { Icon, QrCard } from './SitePieces'
import { useAuth } from '../../lib/auth'
import { appHome } from '../coach/workspace'
import { ANDROID_APK_URL, useMediaQuery } from './siteConfig'
import { icons } from './siteIcons'

const STEPS = ['s1', 's2', 's3', 's4'] as const
const SCREENS: ReactNode[] = [<TodayScreen key="today" />, <WorkoutScreen key="workout" />, <ProgressScreen key="progress" />, <ChatScreen key="chat" />]

/**
 * A week with Pomak in four steps. On wide screens the phone stays in place while the steps
 * scroll past it, and its screen follows the step in the middle of the view; on phones each
 * step carries its own screen.
 */
export function WeekFlow() {
  const { t } = useTranslation()
  // Match the sticky layout's width AND height breakpoint in index.css.
  const sticky = useMediaQuery('(min-width: 900px) and (min-height: 720px)')
  const [active, setActive] = useState(0)
  const section = useRef<HTMLElement>(null)
  const steps = useRef<(HTMLLIElement | null)[]>([])

  // The active step is the one whose middle is closest to the middle of the window, measured
  // on scroll and resize, so it does not depend on observer margins or the window's shape.
  useEffect(() => {
    if (!sticky) return
    let frame = 0
    let visible = typeof IntersectionObserver === 'undefined'
    const pick = () => {
      frame = 0
      const middle = window.innerHeight / 2
      let best = 0
      let bestDistance = Infinity
      steps.current.forEach((step, i) => {
        if (!step) return
        const box = step.getBoundingClientRect()
        const distance = Math.abs(box.top + box.height / 2 - middle)
        if (distance < bestDistance) { bestDistance = distance; best = i }
      })
      setActive(best)
    }
    const schedule = () => { if (visible && !frame) frame = requestAnimationFrame(pick) }
    // No synchronous geometry reads during initial React commit. Measure only when
    // this below-the-fold section is near the viewport; step zero is the initial view.
    const observer = section.current && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
        visible = entry.isIntersecting
        if (visible) schedule()
        else if (frame) { cancelAnimationFrame(frame); frame = 0 }
      }, { rootMargin: '100px' })
      : undefined
    if (observer && section.current) observer.observe(section.current)
    else { visible = true; schedule() }
    window.addEventListener('scroll', schedule, { passive: true })
    window.addEventListener('resize', schedule)
    return () => {
      observer?.disconnect()
      window.removeEventListener('scroll', schedule)
      window.removeEventListener('resize', schedule)
      if (frame) cancelAnimationFrame(frame)
    }
  }, [sticky])

  return (
    <section ref={section} className="site-section site-flow">
      <div className="site-wrap">
        <h2 className="site-h2 max-w-3xl">{t('site.flow.title')}</h2>
        <p className="site-lead">{t('site.flow.lead')}</p>
        <div className="site-flow-grid">
          <ol className="site-flow-steps" style={{ '--flow-progress': (active + 1) / STEPS.length } as CSSProperties}>
            {STEPS.map((step, i) => (
              <li key={step} ref={(el) => { steps.current[i] = el }} data-step={i} className={`site-flow-step${i === active ? ' is-active' : ''}`}>
                <span className="site-flow-num" aria-hidden>{i + 1}</span>
                <div className="min-w-0">
                  <h3 className="site-h3">{t(`site.flow.${step}`)}</h3>
                  <p className="site-flow-text">{t(`site.flow.${step}Text`)}</p>
                  {!sticky && <div className="site-flow-peek"><Phone>{SCREENS[i]}</Phone></div>}
                </div>
              </li>
            ))}
          </ol>
          {sticky && <div className="site-flow-sticky">
            <Phone className="site-flow-phone">
              {SCREENS.map((screen, i) => <div key={i} className={`site-screen${i === active ? ' is-active' : ''}`}>{screen}</div>)}
            </Phone>
          </div>}
        </div>
      </div>
    </section>
  )
}

const arrow = 'M5 12h14M13 6l6 6-6 6'

function Door({ to, photo, title, text, points, cta }: {
  to: string; photo: string; title: string; text: string; points: string[]; cta: string
}) {
  return (
    <Link to={to} className="site-path">
      <img src={photo} alt="" loading="lazy" decoding="async" />
      <span className="site-path-body">
        <span className="site-h3 block">{title}</span>
        <span className="mt-3 block max-w-sm text-white/75">{text}</span>
        <span className="site-path-points">
          {points.map((point) => <span key={point}>{point}</span>)}
        </span>
        <span className="site-path-cta">{cta}<Icon path={arrow} className="size-5" /></span>
      </span>
    </Link>
  )
}

/** The two ways in, each with what that side of the app gives. */
export function PathDoors() {
  const { t } = useTranslation()
  return (
    <section className="site-section">
      <div className="site-wrap">
        <h2 className="site-h2">{t('site.paths.title')}</h2>
        <div className="site-paths">
          <Door
            to="/za-vezbace" photo={trainingPhoto}
            title={t('site.paths.athletes')} text={t('site.paths.athletesText')} cta={t('site.paths.athletesCta')}
            points={[t('site.paths.athletesP1'), t('site.paths.athletesP2'), t('site.paths.athletesP3')]}
          />
          <Door
            to="/za-trenere" photo={coachPhoto}
            title={t('site.paths.coaches')} text={t('site.paths.coachesText')} cta={t('site.paths.coachesCta')}
            points={[t('site.paths.coachesP1'), t('site.paths.coachesP2'), t('site.paths.coachesP3')]}
          />
        </div>
      </div>
    </section>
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

function Tile({ title, text, art, className = '' }: { title: string; text: string; art: ReactNode; className?: string }) {
  return (
    <div className={`site-tile ${className}`}>
      <div className="site-tile-art" aria-hidden>{art}</div>
      <h3 className="site-tile-title">{title}</h3>
      <p className="site-tile-text">{text}</p>
    </div>
  )
}

function Toggle({ on }: { on: boolean }) {
  return <span className={`site-toggle${on ? ' is-on' : ''}`}><span /></span>
}

/** Concrete things the app does, each shown rather than described. */
export function Benefits() {
  const { t } = useTranslation()
  const moves = [['bench-press', 'bench'], ['squat', 'squat'], ['pull-up', 'pullup']] as const
  return (
    <section className="site-section !pt-0">
      <div className="site-wrap">
        <h2 className="site-h2">{t('site.benefits.title')}</h2>
        <div className="site-tiles">
          <div className="site-tile site-tile--offline">
            <div className="max-w-md">
              <span className="site-offline-icon" aria-hidden><Icon path={icons.offline} className="size-7" /></span>
              <h3 className="site-tile-title mt-6 !text-[clamp(26px,3vw,34px)]">{t('site.offline.title')}</h3>
              <p className="site-tile-text">{t('site.offline.text')}</p>
            </div>
            <SyncDemo />
          </div>
          <Tile
            title={t('site.benefits.exercises')} text={t('site.benefits.exercisesText')}
            art={<div className="site-tile-moves">
              {moves.map(([slug, key], i) => (
                <div key={slug} className="site-exercise-art" style={{ '--rep-delay': `${i * -1.1}s` } as CSSProperties}>
                  <img src={`/exercises/repdb/${slug}-peak.webp`} alt="" loading="lazy" />
                  <img src={`/exercises/repdb/${slug}-start.webp`} alt="" loading="lazy" className="site-exercise-alt" />
                  <span className="sr-only">{t(`site.benefits.${key}`)}</span>
                </div>
              ))}
            </div>}
          />
          <Tile
            title={t('site.benefits.scan')} text={t('site.benefits.scanText')}
            art={<div className="site-label">
                <p className="text-[11px] font-semibold">{t('site.benefits.label')}</p>
              {[['kcal', '245'], [t('nutrition.proteinShort'), '12 g'], [t('nutrition.carbsShort'), '31 g'], [t('nutrition.fatShort'), '8 g']].map(([k, v]) => (
                <p key={k} className="flex justify-between border-t border-line pt-1 text-[11px] tabular-nums"><span className="text-muted">{k}</span><span className="font-semibold">{v}</span></p>
              ))}
            </div>}
          />
          <Tile
            title={t('site.benefits.copy')} text={t('site.benefits.copyText')}
            art={<div className="app-card !p-3">
              <div className="flex items-baseline justify-between text-[12px]"><span className="font-semibold">{t('site.benefits.breakfast')}</span><span className="tabular-nums text-muted">420 kcal</span></div>
              <span className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-full bg-accent py-2 text-[11px] font-semibold text-on-accent">
                <Icon path="M8 8h11v11H8zM5 16V5h11" className="size-3.5" />{t('diary.copyYesterday')}
              </span>
            </div>}
          />
          <Tile
            title={t('site.benefits.streak')} text={t('site.benefits.streakText')}
            art={<div className="app-card !p-3">
              <div className="flex items-center gap-2 text-[12px] font-semibold"><span className="site-chip-icon !size-7"><Icon path={icons.flame} className="size-3.5" /></span>{t('site.hero.chipStreak')}</div>
              <div className="mt-2.5 grid grid-cols-8 gap-1">
                {Array.from({ length: 8 }, (_, i) => <span key={i} className={`h-5 rounded-md ${i >= 2 ? 'bg-accent' : 'bg-brand-soft'}`} />)}
              </div>
            </div>}
          />
          <Tile
            className="site-tile--pair"
            title={t('site.benefits.everywhere')} text={t('site.benefits.everywhereText')}
            art={<div className="flex items-center gap-2">
              {[icons.android, icons.ios, icons.web].map((path) => <span key={path} className="site-chip-icon !size-10"><Icon path={path} className="size-5" /></span>)}
              <span className="ml-1 rounded-full bg-brand-soft px-3 py-1.5 text-[12px] font-semibold text-brand-dark">SR</span>
              <span className="rounded-full bg-brand-soft px-3 py-1.5 text-[12px] font-semibold text-brand-dark">EN</span>
            </div>}
          />
          <Tile
            className="site-tile--wide"
            title={t('site.benefits.share')} text={t('site.benefits.shareText')}
            art={<div className="app-card grid gap-2 !p-3 text-[12px]">
              <span className="flex items-center justify-between font-semibold">{t('site.benefits.shareTraining')}<span className="text-[11px] font-medium text-muted">{t('site.benefits.shareAlways')}</span></span>
              <span className="flex items-center justify-between border-t border-line pt-2 font-semibold">{t('site.benefits.shareNutrition')}<Toggle on /></span>
              <span className="flex items-center justify-between border-t border-line pt-2 font-semibold">{t('site.benefits.shareReadiness')}<Toggle on={false} /></span>
            </div>}
          />
        </div>
      </div>
    </section>
  )
}

/** Where to get the app, kept short; the full steps live on /preuzmi. */
export function DownloadStrip() {
  const { t } = useTranslation()
  const platforms = [['ios', 'site.download.ios'], ['web', 'site.download.web']] as const
  return (
    <section className="site-section !pt-0">
      <div className="site-wrap">
        <div className="site-strip">
          <div className="min-w-0">
            <h2 className="site-h3">{t('site.download.title')}</h2>
            <p className="mt-3 max-w-lg text-muted">{ANDROID_APK_URL ? t('site.download.lead') : t('site.download.leadSoon')}</p>
            <div className="mt-6 flex flex-wrap gap-2.5">
              {ANDROID_APK_URL
                ? <a href={ANDROID_APK_URL} download className="site-strip-platform site-strip-platform--apk"><Icon path={icons.android} className="size-5" />{t('site.download.androidCta')}</a>
                : <Link to="/preuzmi" className="site-strip-platform"><Icon path={icons.android} className="size-5" />{t('site.download.android')}</Link>}
              {platforms.map(([icon, label]) => (
                <Link key={icon} to="/preuzmi" className="site-strip-platform">
                  <Icon path={icons[icon]} className="size-5" />{t(label)}
                </Link>
              ))}
            </div>
            <Link to="/preuzmi" className="site-strip-link">{t('site.strip.how')}<Icon path={arrow} className="size-4" /></Link>
          </div>
          <div className="site-strip-qr"><QrCard /></div>
        </div>
      </div>
    </section>
  )
}

/** The last call on the home page: both ways in, with the app itself beside them. */
export function FinalCta({ photo }: { photo: string }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  return (
    <section className="site-final">
      <img className="site-band-photo" src={photo} alt="" loading="lazy" decoding="async" />
      <span className="topo-layer" />
      <div className="site-wrap site-final-grid">
        <div className="site-final-copy">
          <h2 className="site-display">{t('site.closing.title')}</h2>
          <p className="site-hero-lead">{t('site.closing.text')}</p>
          <div className="mt-9 flex flex-wrap gap-3">
            {me ? <Link to={appHome(me)} className="site-btn site-btn--action site-btn--lg">{t('site.nav.openApp')}</Link> : (
              <>
                <Link to="/registracija" className="site-btn site-btn--action site-btn--lg">{t('site.hero.start')}</Link>
                <Link to="/registracija?nalog=trener" className="site-btn site-btn--glass site-btn--lg">{t('site.final.coach')}</Link>
              </>
            )}
          </div>
        </div>
        <div className="site-final-art" aria-hidden>
          <div className="site-final-phone site-final-phone--back"><Phone><ProgressScreen /></Phone></div>
          <div className="site-final-phone site-final-phone--front"><Phone><WorkoutScreen /></Phone></div>
        </div>
      </div>
    </section>
  )
}
