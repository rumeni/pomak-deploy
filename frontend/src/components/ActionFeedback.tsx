import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

/** Shared Pomak feedback: no modal for routine actions, no animation required.
 * Local/outbox success must be labeled queued, not server-confirmed.
 */
export function ActionFeedback({ message, detail, kind = 'success', floating = false, timed = false, action, onDismiss }: {
  message: string
  detail?: string
  kind?: 'success' | 'queued' | 'info' | 'error'
  floating?: boolean
  /** Goes away by itself like a floating one, but placed by its container (the app-wide toaster). */
  timed?: boolean
  /** E.g. undo; the message then stays a little longer. */
  action?: { label: string; onClick: () => void; disabled?: boolean }
  onDismiss?: () => void
}) {
  const { t } = useTranslation()
  const hasAction = !!action
  useEffect(() => {
    if (!(floating || timed) || !onDismiss) return
    // An error stays long enough to read, then goes; it can always be closed with ×.
    const timer = window.setTimeout(onDismiss, kind === 'error' ? 9000 : hasAction ? 8000 : 4000)
    return () => window.clearTimeout(timer)
  }, [message, detail, floating, timed, kind, hasAction, onDismiss])
  return <div className={floating ? 'pointer-events-none fixed inset-x-4 z-50 mx-auto max-w-md' : ''} style={floating ? { bottom: 'calc(5.5rem + env(safe-area-inset-bottom, 0px))' } : undefined}>
    <div role={kind === 'error' ? 'alert' : 'status'} className={`pointer-events-auto flex items-start gap-3 rounded-2xl border bg-card p-3 ${kind === 'error' ? 'border-danger/40' : 'border-line'} ${floating || timed ? 'shadow-lg' : ''}`}>
      <span aria-hidden className={`flex size-9 shrink-0 items-center justify-center rounded-full ${kind === 'error' ? 'bg-danger/10 text-danger' : 'bg-brand-soft text-brand-dark'}`}>
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {kind === 'queued' ? <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></> : kind === 'success' ? <path d="m5 12 4 4L19 6"/> : <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7h.01"/></>}
        </svg>
      </span>
      <div className="min-w-0 flex-1"><p className="font-semibold [overflow-wrap:anywhere]">{message}</p>{detail && <p className="mt-0.5 text-sm text-muted">{detail}</p>}</div>
      {action && <button type="button" onClick={action.onClick} disabled={action.disabled} className="min-h-11 shrink-0 rounded-xl px-3 font-semibold text-brand-dark underline active:bg-brand-soft disabled:opacity-50">{action.label}</button>}
      {onDismiss && <button type="button" aria-label={t('feedback.dismiss')} onClick={onDismiss} className="flex size-11 shrink-0 items-center justify-center rounded-full text-muted active:bg-line">×</button>}
    </div>
  </div>
}
