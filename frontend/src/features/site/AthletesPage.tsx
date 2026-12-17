import type { CSSProperties, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import coachPhoto from '../../assets/photos/coach.webp'
import nutritionPhoto from '../../assets/photos/nutrition.webp'
import progressPhoto from '../../assets/photos/progress.webp'
import todayPhoto from '../../assets/photos/today.webp'
import trainingPhoto from '../../assets/photos/training.webp'
import { REPDB_IMAGES } from '../training/exerciseIllustrations'
import { MacroCard, Phone, TodayScreen, WeightCard } from './Mockups'
import { SiteLayout } from './SiteLayout'
import { ClosingBand, PhotoHero, Steps } from './SitePieces'
import { usePageMeta } from './usePageMeta'

/** A few of the most common exercises with their real illustrations; hover shows the other position. */
function ExerciseShowcase() {
  const { t } = useTranslation()
  const raw: unknown = t('site.library.ex', { returnObjects: true })
  const names = raw && typeof raw === 'object' ? (raw as Record<string, string>) : {}
  return (
    <section className="site-section">
      <div className="site-wrap">
        <div className="max-w-2xl">
          <h2 className="site-h2">{t('site.library.title')}</h2>
          <p className="site-lead">{t('site.training.text')}</p>
        </div>
        <div className="site-library-grid">
          {Object.entries(names).map(([slug, name], i) => {
            const [start, peak] = REPDB_IMAGES[slug] ?? []
            if (!peak) return null
            return (
              <figure key={slug} className="site-exercise" style={{ '--rep-delay': `${i * -0.7}s` } as CSSProperties}>
                <div className="site-exercise-art">
                  <img src={`/exercises/repdb/${peak}.webp`} alt="" loading="lazy" decoding="async" />
                  <img src={`/exercises/repdb/${start}.webp`} alt="" loading="lazy" decoding="async" className="site-exercise-alt" />
                </div>
                <figcaption>{name}</figcaption>
              </figure>
            )
          })}
        </div>
      </div>
    </section>
  )
}

function PhotoCard({ photo, title, text, card }: { photo: string; title: string; text: string; card: ReactNode }) {
  return (
    <article className="site-photo-card">
      <img src={photo} alt="" loading="lazy" decoding="async" />
      <div className="site-photo-card-body">
        <h3 className="site-h3">{title}</h3>
        <p className="mt-3 max-w-md text-white/75">{text}</p>
        <div className="site-photo-card-widget">{card}</div>
      </div>
    </article>
  )
}

export function AthletesPage() {
  const { t } = useTranslation()
  usePageMeta(t('site.meta.athletes'), t('site.paths.athletesText'))
  return (
    <SiteLayout>
      <PhotoHero photo={todayPhoto} className="site-hero--short">
        <div className="site-wrap site-hero-short">
          <h1 className="site-display site-intro-line max-w-4xl">{t('site.athletes.title')}</h1>
          <p className="site-hero-lead site-intro-fade" style={{ animationDelay: '250ms' }}>{t('site.paths.athletesText')}</p>
          <div className="mt-9 site-intro-fade" style={{ animationDelay: '380ms' }}>
            <Link to="/registracija" className="site-btn site-btn--action site-btn--lg">{t('site.hero.start')}</Link>
          </div>
        </div>
      </PhotoHero>

      <ExerciseShowcase />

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

      <section className="site-section">
        <div className="site-wrap site-duo">
          <PhotoCard photo={nutritionPhoto} title={t('site.nutrition.title')} text={t('site.nutrition.text')} card={<MacroCard />} />
          <PhotoCard photo={progressPhoto} title={t('site.progress.title')} text={t('site.progress.text')} card={<WeightCard />} />
        </div>
      </section>

      <ClosingBand photo={trainingPhoto} title={t('site.closing.title')} text={t('site.closing.text')} cta={t('site.hero.start')} to="/registracija" />
    </SiteLayout>
  )
}
