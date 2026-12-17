import { dismissToast, useToasts } from '../lib/toast'
import { ActionFeedback } from './ActionFeedback'

/** Messages after an action, above the tab bar on the phone and at the bottom right on a computer. */
export function Toaster() {
  const toasts = useToasts()
  if (!toasts.length) return null
  return (
    <div className="toaster" aria-live="polite">
      {toasts.map((toast) => (
        <ActionFeedback key={toast.id} kind={toast.kind} message={toast.message} detail={toast.detail}
          timed onDismiss={() => dismissToast(toast.id)} />
      ))}
    </div>
  )
}
