import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { ANDROID_APK_URL } from './siteConfig'

const icons = {
  android: 'M7 10h10v8a1 1 0 01-1 1H8a1 1 0 01-1-1zM7 10a5 5 0 0110 0M9 6L8 4M15 6l1-2M4 11v5M20 11v5',
  ios: 'M8 3h8a2 2 0 012 2v14a2 2 0 01-2 2H8a2 2 0 01-2-2V5a2 2 0 012-2zM11 18h2',
  web: 'M3 5h18v11H3zM8 20h8M12 16v4',
}

function Icon({ path }: { path: string }) {
  return (
    <span className="grid size-11 place-items-center rounded-2xl bg-brand-soft text-brand-dark" aria-hidden>
      <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d={path} /></svg>
    </span>
  )
}

/** Android, iPhone and desktop side by side: how to get Pomak on each. */
export function DownloadCards({ detailed = false }: { detailed?: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="grid gap-4 md:grid-cols-3">
      <div className="site-card">
        <Icon path={icons.android} />
        <h3 className="mt-4 text-lg font-semibold">{t('site.download.android')}</h3>
        <p className="mt-1 text-sm text-muted">{ANDROID_APK_URL ? t('site.download.androidText') : t('site.download.androidSoon')}</p>
        {ANDROID_APK_URL
          ? <a href={ANDROID_APK_URL} className="site-btn site-btn--primary mt-5" download>{t('site.download.androidCta')}</a>
          : <Link to="/prijava" className="site-btn site-btn--soft mt-5">{t('site.download.webCta')}</Link>}
        {!detailed && ANDROID_APK_URL && <Link to="/preuzmi" className="mt-3 text-sm font-semibold text-brand-dark underline">{t('site.download.how')}</Link>}
      </div>
      <div className="site-card">
        <Icon path={icons.ios} />
        <h3 className="mt-4 text-lg font-semibold">{t('site.download.ios')}</h3>
        <p className="mt-1 text-sm text-muted">{t('site.download.iosText')}</p>
        <Link to="/prijava" className="site-btn site-btn--soft mt-5">{t('site.download.webCta')}</Link>
      </div>
      <div className="site-card">
        <Icon path={icons.web} />
        <h3 className="mt-4 text-lg font-semibold">{t('site.download.web')}</h3>
        <p className="mt-1 text-sm text-muted">{t('site.download.webText')}</p>
        <Link to="/prijava" className="site-btn site-btn--soft mt-5">{t('site.download.webCta')}</Link>
      </div>
    </div>
  )
}
