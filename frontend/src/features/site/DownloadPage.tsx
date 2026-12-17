import { useTranslation } from 'react-i18next'

import todayPhoto from '../../assets/photos/today.webp'
import { SiteLayout } from './SiteLayout'
import { DownloadPanel, PhotoHero, QrCard } from './SitePieces'
import { usePageMeta } from './usePageMeta'

export function DownloadPage() {
  const { t } = useTranslation()
  usePageMeta(t('site.meta.download'), t('site.download.lead'))
  return (
    <SiteLayout>
      <PhotoHero photo={todayPhoto} className="site-hero--short">
        <div className="site-wrap site-hero-short">
          <h1 className="site-display site-intro-line">{t('site.install.title')}</h1>
          <p className="site-hero-lead site-intro-fade" style={{ animationDelay: '250ms' }}>{t('site.install.lead')}</p>
        </div>
      </PhotoHero>
      <section className="site-section">
        <div className="site-wrap site-download-grid">
          <DownloadPanel withSteps />
          <div className="site-download-aside"><QrCard /></div>
        </div>
      </section>
    </SiteLayout>
  )
}
