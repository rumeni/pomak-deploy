import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'

import type { GoogleProof } from './googleClient'

/** The Google confirmation the web brought back to this page, taken once (then gone from history). */
export function useGoogleProof(): GoogleProof | null {
  const location = useLocation()
  const navigate = useNavigate()
  const state = location.state as { googleProof?: GoogleProof } | null
  const [proof] = useState(() => state?.googleProof ?? null)
  useEffect(() => {
    if (state?.googleProof) navigate(location.pathname, { replace: true, state: null })
  }, [state, location.pathname, navigate])
  return proof
}
