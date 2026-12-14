import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { ScreenHeader } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { useSummary } from './api'

/** Pomak Studio: the shared library a content editor maintains for every user. */
export function StudioHomePage() {
  const { t } = useTranslation()
  const back = useBackTo('/profil')
  const { data } = useSummary()
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('studio.title')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <p className="text-muted">{t('studio.intro')}</p>
        <Section to="/studio/namirnice" title={t('studio.foods')} text={t('studio.foodsText')}>
          {data && (
            <>
              {t('studio.count.published', { count: data.foods })}
              {data.food_drafts > 0 && <> · {t('studio.count.drafts', { count: data.food_drafts })}</>}
            </>
          )}
        </Section>
        {!!data?.foods_unverified && (
          <Link to="/studio/namirnice?status=unverified" className="flex min-h-12 items-center rounded-2xl bg-accent/15 px-4 py-2 font-semibold active:bg-accent/25">
            {t('studio.count.unverified', { count: data.foods_unverified })}
          </Link>
        )}
        <Section to="/studio/vezbe" title={t('studio.exercises')} text={t('studio.exercisesText')}>
          {data && (
            <>
              {t('studio.count.published', { count: data.exercises })}
              {data.exercise_drafts > 0 && <> · {t('studio.count.drafts', { count: data.exercise_drafts })}</>}
            </>
          )}
        </Section>
        <Section to="/studio/istorija" title={t('studio.history')} text={t('studio.historyText')} />
      </div>
    </div>
  )
}

function Section({ to, title, text, children }: { to: string; title: string; text: string; children?: ReactNode }) {
  return (
    <Link to={to} className="app-card flex items-center justify-between gap-3 active:bg-brand-soft">
      <span className="min-w-0">
        <span className="block text-lg font-bold tracking-tight">{title}</span>
        <span className="block text-sm text-muted">{text}</span>
        {children && <span className="mt-1 block text-sm font-medium">{children}</span>}
      </span>
      <span aria-hidden className="text-muted">›</span>
    </Link>
  )
}
