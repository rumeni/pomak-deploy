import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/** How much was recognised, at a glance. */
export function ImportSummary({ sure, total, text }: { sure: number; total: number; text: string }) {
  const { t } = useTranslation()
  return (
    <div role="status" className="rounded-2xl bg-card p-4 ring-1 ring-line">
      <p className="text-2xl font-extrabold tabular-nums">{t('importPlan.recognised', { sure, total })}</p>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface ring-1 ring-line" aria-hidden><div className="h-full bg-brand" style={{ width: `${total ? (100 * sure) / total : 0}%` }} /></div>
      <p className="mt-2 text-sm text-muted">{sure === total ? t('importPlan.allSure') : text}</p>
    </div>
  )
}

/** One written name and what it is taken for; a tap changes it. */
export function MatchRow({ written, detail, chosen, confirmed, leftText, onChange, onConfirm, children }: {
  written: string
  detail?: string
  chosen: string | null
  /** Recognised surely, or chosen by the person. */
  confirmed: boolean
  /** What happens to it when nothing is chosen. */
  leftText: string
  onChange: () => void
  /** The suggestion is right. */
  onConfirm?: () => void
  children?: ReactNode
}) {
  const { t } = useTranslation()
  return (
    <li className="border-b border-line px-4 py-3 last:border-0">
      <button type="button" onClick={onChange} aria-label={`${t('importPlan.change')}: ${written}`} className="flex min-h-11 w-full items-center gap-3 rounded-lg text-left active:bg-brand-soft">
        <span aria-hidden className={`grid size-6 shrink-0 place-items-center rounded-full text-sm font-bold ${confirmed ? 'bg-brand text-white' : 'bg-accent text-black'}`}>{confirmed ? '✓' : '?'}</span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm text-muted [overflow-wrap:anywhere]">{written}{detail && <span className="tabular-nums"> · {detail}</span>}</span>
          <span className={`block font-semibold [overflow-wrap:anywhere] ${chosen ? '' : 'text-muted'}`}>{chosen ?? leftText}</span>
        </span>
        <span className="shrink-0 text-sm font-semibold text-brand-dark">{t('importPlan.change')}</span>
      </button>
      {!confirmed && onConfirm && (
        <div className="mt-1 flex gap-2 pl-9">
          <button type="button" onClick={onConfirm} aria-label={`${t('importPlan.right')}: ${written}`} className="min-h-11 rounded-full bg-brand px-5 text-sm font-semibold text-white active:bg-brand-dark">✓ {t('importPlan.right')}</button>
        </div>
      )}
      {children}
    </li>
  )
}
