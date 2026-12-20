import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import authPhoto from '../../assets/photos/auth.webp'
import authNarrowPhoto from '../../assets/photos/auth-narrow.webp'
import cardTrainingPhoto from '../../assets/photos/card-training.webp'
import { Badge, ExerciseTile, NoteCard, Phone, TodayScreen, WeightCard } from './Mockups'
import { Layer, Stage } from './SiteStage'
import { SiteLayout } from './SiteLayout'
import { Benefits, DownloadStrip, FinalCta, PathDoors, WeekFlow } from './HomeSections'
import { Icon, PhotoHero } from './SitePieces'
import { ANDROID_APK_URL } from './siteConfig'
import { icons } from './siteIcons'
import { usePageMeta } from './usePageMeta'

export function LandingPage() {
  const { t } = useTranslation()
  const tagline = t('common.tagline').split(/(?<=\.)\s+/).map((line) => line.replace(/\.$/, ''))
  usePageMeta(t('site.meta.home'), t('site.hero.lead'))

  return (
    <SiteLayout>
      <PhotoHero photo={authPhoto} narrowPhoto={authNarrowPhoto} className="site-hero--home">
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
                : <Link to="/prijava" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.login')}</Link>}
            </div>
            <p className="mt-6 text-sm text-white/55 site-intro-fade" style={{ animationDelay: '600ms' }}>{t('site.hero.note')}</p>
          </div>
          {/* Both compositions are in the page and CSS shows the one for the screen, so the
              prerendered phone layout hydrates unchanged on a computer too. */}
          <Stage width={420} height={640} className="site-hero-stage site-hero-stage--narrow">
            <Layer x={75} y={30} depth={6} delay={250}><Phone><TodayScreen /></Phone></Layer>
            <Layer x={295} y={80} width={125} depth={16} delay={560} tilt={4}><ExerciseTile name={t('site.mock.benchShort')} /></Layer>
            <Layer x={8} y={190} depth={24} delay={680} tilt={-4}><Badge icon={<Icon path={icons.flame} className="size-4" />} text={t('site.hero.chipStreak')} /></Layer>
            <Layer x={200} y={430} width={215} depth={20} delay={800} tilt={3}><WeightCard /></Layer>
          </Stage>
          <Stage width={660} height={640} className="site-hero-stage site-hero-stage--wide">
            <Layer x={195} y={30} depth={6} delay={250}><Phone><TodayScreen /></Phone></Layer>
            <Layer x={425} y={70} width={175} depth={16} delay={560} tilt={4}><ExerciseTile name={t('site.mock.bench')} /></Layer>
            <Layer x={35} y={200} depth={26} delay={660} tilt={-4}><Badge icon={<Icon path={icons.flame} className="size-4" />} text={t('site.hero.chipStreak')} /></Layer>
            <Layer x={425} y={350} width={225} depth={22} delay={760} tilt={3}><WeightCard /></Layer>
            <Layer x={10} y={420} width={230} depth={20} delay={860} tilt={-3}><NoteCard /></Layer>
          </Stage>
        </div>
      </PhotoHero>

      <WeekFlow />
      <PathDoors />
      <Benefits />
      <DownloadStrip />
      <FinalCta photo={cardTrainingPhoto} />
    </SiteLayout>
  )
}
