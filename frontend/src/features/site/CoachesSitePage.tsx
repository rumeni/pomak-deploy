import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import coachPhoto from '../../assets/photos/coach.webp'
import trainingPhoto from '../../assets/photos/card-training.webp'
import { BookingCard, CoachScreen, MessageCard, Phone, ProgramCard } from './Mockups'
import { Layer, Stage } from './SiteStage'
import { SiteLayout } from './SiteLayout'
import { ClosingBand, Icon, PhotoHero, Steps } from './SitePieces'
import { useNarrow } from './siteConfig'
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
  const narrow = useNarrow()
  return (
    <SiteLayout>
      <PhotoHero photo={coachPhoto}>
        <div className="site-wrap site-hero-grid">
          <div className="site-hero-copy">
            <h1 className="site-display site-intro-line">{t('site.coaches.title')}</h1>
            <p className="site-hero-lead site-intro-fade" style={{ animationDelay: '250ms' }}>{t('site.coaches.lead')}</p>
            <div className="mt-9 flex flex-wrap gap-3 site-intro-fade" style={{ animationDelay: '380ms' }}>
              <Link to="/registracija?nalog=trener" className="site-btn site-btn--action site-btn--lg">{t('site.coaches.cta')}</Link>
              <Link to="/prijava" className="site-btn site-btn--glass site-btn--lg">{t('site.nav.login')}</Link>
            </div>
          </div>
          {narrow ? (
            <Stage width={420} height={640} className="site-hero-stage">
              <Layer x={75} y={30} depth={6} delay={250}><Phone><CoachScreen /></Phone></Layer>
              <Layer x={215} y={110} width={200} depth={22} delay={600} tilt={3}><MessageCard /></Layer>
              <Layer x={5} y={410} width={245} depth={18} delay={760} tilt={-3}><BookingCard /></Layer>
            </Stage>
          ) : (
            <Stage width={660} height={640} className="site-hero-stage">
              <Layer x={195} y={30} depth={6} delay={250}><Phone><CoachScreen /></Phone></Layer>
              <Layer x={425} y={70} width={220} depth={26} delay={560} tilt={3}><MessageCard /></Layer>
              <Layer x={0} y={230} width={245} depth={20} delay={680} tilt={-3}><BookingCard /></Layer>
              <Layer x={425} y={400} width={220} depth={18} delay={800} tilt={2}><ProgramCard /></Layer>
            </Stage>
          )}
        </div>
      </PhotoHero>

      <section className="site-section">
        <div className="site-wrap">
          <ul className="site-feature-list">
            {[1, 2, 3, 4, 5, 6].map((n, i) => (
              <li key={n} className="site-feature-item">
                <span className="site-feature-icon"><Icon path={featureIcons[i]} /></span>
                <div>
                  <h2 className="text-xl font-semibold tracking-tight">{t(`site.coaches.f${n}`)}</h2>
                  <p className="mt-1.5 text-muted">{t(`site.coaches.f${n}Text`)}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="site-section site-section--tint">
        <div className="site-wrap">
          <h2 className="site-h2">{t('site.coaches.stepsTitle')}</h2>
          <Steps steps={(['s1', 's2', 's3'] as const).map((s) => ({ title: t(`site.coaches.${s}`), text: t(`site.coaches.${s}Text`) }))} />
        </div>
      </section>

      <ClosingBand photo={trainingPhoto} title={t('site.coaches.clientsTitle')} text={t('site.coaches.clientsText')} cta={t('site.coaches.cta')} to="/registracija?nalog=trener" />
    </SiteLayout>
  )
}
