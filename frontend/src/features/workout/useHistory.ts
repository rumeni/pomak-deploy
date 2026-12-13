import { useEffect } from 'react'

import { useSessions } from './api'
import { saveHistory } from './historyCache'

/** The finished workouts; every successful load refreshes the copy kept on the phone (the latest 30). */
export function useHistory(ownerId: string | undefined) {
  const query = useSessions(ownerId)
  const firstPage = query.data?.pages[0]
  useEffect(() => {
    if (ownerId && firstPage) void saveHistory(ownerId, firstPage)
  }, [ownerId, firstPage])
  return query
}
