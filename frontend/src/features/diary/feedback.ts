import { useCallback, useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

export type DiaryFeedback = { ownerId: string; date: string; message: string; kind: 'queued' | 'success' | 'info' | 'error' }

export function useDiaryFeedback(ownerId: string | undefined, date: string) {
  const location = useLocation()
  const navigate = useNavigate()
  const [notice, setNotice] = useState<DiaryFeedback | null>(null)
  const dismiss = useCallback(() => setNotice(null), [])
  useEffect(() => {
    const incoming = (location.state as { diaryFeedback?: DiaryFeedback } | null)?.diaryFeedback
    if (!incoming) return
    if (incoming.ownerId === ownerId && incoming.date === date) setNotice(incoming)
    // Consume once: browser back or refresh cannot replay success.
    navigate(location.pathname + location.search + location.hash, { replace: true, state: null })
  }, [location, navigate, ownerId, date])
  const publish = (message: string, kind: DiaryFeedback['kind'] = 'queued') => {
    setNotice(message && ownerId ? { ownerId, date, message, kind } : null)
  }
  return { notice: notice?.ownerId === ownerId && notice?.date === date ? notice : null, publish, dismiss }
}
