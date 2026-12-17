import { useTranslation } from 'react-i18next'

import { DownloadCards } from './DownloadCards'
import { SiteLayout } from './SiteLayout'
import { usePageMeta } from './usePageMeta'
import { ANDROID_APK_URL } from './siteConfig'

function Steps({ title, steps }: { title: string; steps: string[] }) {
  return (
    <div className="site-card">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ol className="mt-4 grid gap-3">
        {steps.map((step, i) => (
          <li key={step} className="flex gap-3">
            <span className="site-step-number site-step-number--sm" aria-hidden>{i + 1}</span>
            <span className="pt-0.5">{step}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

export function DownloadPage() {
  const { t } = useTranslation()
  usePageMeta(t('site.meta.download'), t('site.download.lead'))
  return (
    <SiteLayout>
      <section className="site-section">
        <div className="site-wrap">
          <div className="site-intro">
            <h1 className="site-h2">{t('site.install.title')}</h1>
            <p className="site-lead">{t('site.install.lead')}</p>
          </div>
          <div className="mt-12"><DownloadCards detailed /></div>
          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {ANDROID_APK_URL && (
              <div>
                <Steps title={`${t('site.install.androidTitle')}: ${t('site.install.androidSteps').toLowerCase()}`}
                  steps={[t('site.install.a1'), t('site.install.a2'), t('site.install.a3'), t('site.install.a4')]} />
                <p className="mt-3 px-1 text-sm text-muted">{t('site.install.androidNote')}</p>
              </div>
            )}
            <Steps title={t('site.install.iosTitle')} steps={[t('site.install.i1'), t('site.install.i2'), t('site.install.i3')]} />
            <Steps title={t('site.install.webTitle')} steps={[t('site.install.w1'), t('site.install.w2')]} />
          </div>
        </div>
      </section>
    </SiteLayout>
  )
}
