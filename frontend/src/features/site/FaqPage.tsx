import { useTranslation } from 'react-i18next'

import progressPhoto from '../../assets/photos/progress.webp'
import trainingPhoto from '../../assets/photos/training.webp'
import { SiteLayout } from './SiteLayout'
import { ClosingBand, PhotoHero } from './SitePieces'
import { ANDROID_APK_URL } from './siteConfig'
import { usePageMeta } from './usePageMeta'

export function FaqPage() {
  const { t } = useTranslation()
  usePageMeta(t('site.meta.faq'), t('site.faq.lead'))
  // The Google Play question only makes sense once the APK is offered here.
  const questions = [1, 2, 3, 4, ...(ANDROID_APK_URL ? [5] : []), 6]
  return (
    <SiteLayout>
      <PhotoHero photo={progressPhoto} className="site-hero--short">
        <div className="site-wrap site-hero-short">
          <h1 className="site-display site-intro-line">{t('site.faq.title')}</h1>
          <p className="site-hero-lead site-intro-fade">{t('site.faq.lead')}</p>
        </div>
      </PhotoHero>
      <section className="site-section">
        <div className="site-wrap">
          <div className="site-faq-list">
            {questions.map((n, i) => (
              <details key={n} className="site-faq" open={i === 0}>
                <summary>{t(`site.faq.q${n}`)}</summary>
                <p>{t(`site.faq.a${n}`)}</p>
              </details>
            ))}
          </div>
        </div>
      </section>
      <ClosingBand photo={trainingPhoto} title={t('site.closing.title')} text={t('site.closing.text')} cta={t('site.faq.more')} to="/registracija" />
    </SiteLayout>
  )
}
