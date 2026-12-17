import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { NutritionScreen, Phone, ProgressScreen, WorkoutScreen } from './Mockups'
import { Icon } from './SitePieces'
import { ANDROID_APK_URL } from './siteConfig'
import { icons } from './siteIcons'

const ADVANCE_MS = 6000

/**
 * The hero: the tagline's three lines are the switch. Each one shows its screen in the phone and
 * its own line of text; they advance on their own until the visitor picks one.
 */
export function Showcase() {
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
            <button key={item.line} type="button" role="tab" style={{ animationDelay: `${120 + i * 90}ms` }} id={`pomak-tab-${i}`} aria-selected={i === active} aria-controls="pomak-showcase"
              className="site-switch-line site-intro-line" onClick={() => pick(i)}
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
        <p className="site-hero-lead site-intro-fade" style={{ animationDelay: '420ms' }} aria-live="polite">{items[active].text}</p>
        <div className="mt-9 flex flex-wrap gap-3 site-intro-fade" style={{ animationDelay: '520ms' }}>
          <Link to="/registracija" className="site-btn site-btn--action site-btn--lg">{t('site.hero.start')}</Link>
          {ANDROID_APK_URL
            ? <Link to="/preuzmi" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.android')}</Link>
            : <Link to="/prijava" className="site-btn site-btn--glass site-btn--lg">{t('site.hero.browser')}</Link>}
        </div>
        <p className="mt-6 text-sm text-white/55 site-intro-fade" style={{ animationDelay: '600ms' }}>{t('site.hero.note')}</p>
      </div>
      <div className="site-hero-art site-intro-phone" id="pomak-showcase" role="tabpanel" aria-labelledby={`pomak-tab-${active}`}>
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
