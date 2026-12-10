import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'
import { ActionFeedback } from '../../components/ActionFeedback'
import { useAuth } from '../../lib/auth'

type Notice = { ownerId: string; scope: string; name: string }

export function routineFeedbackState(ownerId: string | undefined, scope: string, name: string) {
  return ownerId ? { routineFeedback: { ownerId, scope, name } } : null
}

/** A confirmed save follows the user back to the correct list, once. */
export function RoutineFeedback({ scope }: { scope: string }) {
  const { me } = useAuth()
  const { t } = useTranslation()
  const location = useLocation()
  const navigate = useNavigate()
  const incoming = (location.state as { routineFeedback?: Notice } | null)?.routineFeedback
  const match = incoming?.ownerId === me?.id && incoming?.scope === scope ? incoming ?? null : null
  const [state, setState] = useState(() => ({ key: location.key, notice: match }))
  if (incoming && state.key !== location.key) setState({ key: location.key, notice: match })
  const dismiss = useCallback(() => setState(current => ({ ...current, notice: null })), [])
  useEffect(() => {
    if (incoming) navigate(location.pathname + location.search + location.hash, { replace: true, state: null })
  }, [incoming, location.pathname, location.search, location.hash, navigate])
  const notice = state.notice
  if (!notice || notice.ownerId !== me?.id || notice.scope !== scope) return null
  return <ActionFeedback message={t('routine.savedTitle')} detail={notice.name} floating onDismiss={dismiss} />
}
