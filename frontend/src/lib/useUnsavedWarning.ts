import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'

import { useAskBeforeBack, useCloseOnBack } from './backNavigation'
import { useLeaveGuard } from './leaveGuard'

/** Prevent accidental loss of an unfinished web edit on reload or explicit Back.
 * A successful save navigates normally; only abandoning the edit asks for consent.
 */
export function useUnsavedWarning(dirty: boolean): (leave: () => void) => void {
  const { t } = useTranslation()
  useLeaveGuard(dirty, t('common.leaveUnsaved'))
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  return (leave) => {
    if (!dirty || window.confirm(t('common.leaveUnsaved'))) leave()
  }
}

/**
 * A page with a form on it: every way out (its own back arrow, the phone's or the browser's back
 * button, the tab bar, a reload) asks first while the form is `dirty`. Returns the arrow's action.
 */
export function useAskBeforeLeaving(dirty: boolean, leave: () => void): () => void {
  const { t } = useTranslation()
  const confirmLeave = useUnsavedWarning(dirty)
  const allowLeaving = useAskBeforeBack(dirty, t('common.leaveUnsaved'))
  const back = () => confirmLeave(() => { if (dirty) allowLeaving(); leave() })
  useCloseOnBack(back, dirty)
  return back
}

/** The form tells its page whether it holds answers that are not saved. */
export function useReportDirty(dirty: boolean, onDirty: (dirty: boolean) => void): void {
  useEffect(() => {
    onDirty(dirty)
    return () => onDirty(false)
  }, [dirty, onDirty])
}
