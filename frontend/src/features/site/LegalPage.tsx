import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { LanguageMenu } from '../../components/LanguageMenu'
import { usePageMeta } from './usePageMeta'

export type LegalDocument = 'privacy' | 'terms'
export const LEGAL_PATHS = { privacy: '/privatnost', terms: '/uslovi-koriscenja' } as const

export function legalDocument(pathname: string): LegalDocument | null {
  const path = pathname.replace(/\/+$/, '')
  return path === LEGAL_PATHS.privacy ? 'privacy' : path === LEGAL_PATHS.terms ? 'terms' : null
}

const controller = (import.meta.env.VITE_LEGAL_CONTROLLER as string | undefined)?.trim()
const email = (import.meta.env.VITE_LEGAL_CONTACT_EMAIL as string | undefined)?.trim()

export function LegalLinks({ className = '' }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t('legal.documents')} className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${className}`}>
      <Link className="underline underline-offset-2" to={LEGAL_PATHS.privacy}>{t('legal.privacy')}</Link>
      <Link className="underline underline-offset-2" to={LEGAL_PATHS.terms}>{t('legal.terms')}</Link>
    </nav>
  )
}

/** Public independently of session, verification, onboarding and API availability. */
export function LegalPage({ document: kind }: { document: LegalDocument }) {
  const { t } = useTranslation()
  const title = t(`legal.${kind}`)
  const intro = t(`legal.${kind}Intro`)
  usePageMeta(`${title} | POMAK`, intro)
  useEffect(() => { window.scrollTo(0, 0) }, [kind])
  const prefix = kind === 'privacy' ? 'p' : 't'

  return (
    <div className="min-h-dvh bg-surface text-ink pt-safe pb-safe">
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-5 py-4">
          <Link to="/" className="brand-wordmark text-ink" aria-label={t('legal.home')}>POMAK</Link>
          <LanguageMenu />
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-9 sm:py-14">
        <Link to="/" className="text-sm font-semibold text-brand-dark underline underline-offset-2">{t('legal.home')}</Link>
        <h1 className="mt-4 font-display text-3xl font-bold sm:text-5xl">{title}</h1>
        <p className="mt-3 text-sm text-muted">{t('legal.updated')}</p>
        <p className="mt-5 text-base leading-relaxed">{intro}</p>
        {(!controller || !email) && <p role="note" className="mt-5 rounded-xl border border-line bg-card p-4 text-sm">{t('legal.draft')}</p>}
        <article className="mt-8 space-y-8">
          {Array.from({ length: 7 }, (_, i) => i + 1).map((n) => (
            <section key={n} className="space-y-2">
              <h2 className="text-xl font-semibold">{t(`legal.${prefix}${n}h`)}</h2>
              <p className="leading-relaxed text-muted">{t(`legal.${prefix}${n}`)}</p>
              {kind === 'privacy' && n === 6 && (
                <a href="https://www.poverenik.rs/" className="text-sm font-medium text-brand-dark underline">poverenik.rs</a>
              )}
            </section>
          ))}
          <section className="space-y-2">
            <h2 className="text-xl font-semibold">{t('legal.contact')}</h2>
            <p className="leading-relaxed text-muted">{t('legal.contactText')}</p>
            {controller && <p>{controller}</p>}
            {email && <a className="break-all text-brand-dark underline" href={`mailto:${email}`}>{email}</a>}
          </section>
        </article>
      </main>
      <footer className="border-t border-line bg-card px-5 py-6 text-sm text-muted">
        <LegalLinks className="justify-center" />
      </footer>
    </div>
  )
}
