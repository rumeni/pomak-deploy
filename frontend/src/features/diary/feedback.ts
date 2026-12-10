import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export type DiaryFeedback = { ownerId: string; date: string; message: string; kind: 'queued' | 'success' | 'info' | 'error' }

export function useDiaryFeedback(ownerId: string | undefined, date: string) {
  const location = useLocation()
  const navigate = useNavigate()
  const incoming = (location.state as { diaryFeedback?: DiaryFeedback } | null)?.diaryFeedback
  const matching = incoming?.ownerId === ownerId && incoming?.date === date ? incoming ?? null : null
  const [state, setState] = useState(() => ({ key: location.key, notice: matching }))
  if (incoming && state.key !== location.key) setState({ key: location.key, notice: matching })
  const dismiss = useCallback(() => setState(current => ({ ...current, notice: null })), [])
  useEffect(() => {
    if (!incoming) return
    // Consume once: browser back or refresh cannot replay success.
    navigate(location.pathname + location.search + location.hash, { replace: true, state: null })
  }, [incoming, location.pathname, location.search, location.hash, navigate])
  const publish = (message: string, kind: DiaryFeedback['kind'] = 'queued') => {
    setState(current => ({ ...current, notice: message && ownerId ? { ownerId, date, message, kind } : null }))
  }
  return { notice: state.notice?.ownerId === ownerId && state.notice?.date === date ? state.notice : null, publish, dismiss }
}
