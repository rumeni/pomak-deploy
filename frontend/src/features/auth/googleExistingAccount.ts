import axios from 'axios'

export interface GoogleExistingAccount { email?: string }

/** Only a conflict returned after Google's ID token has been verified qualifies. */
export function googleExistingAccount(error: unknown): GoogleExistingAccount | null {
  if (!axios.isAxiosError(error) || error.response?.status !== 409) return null
  const data = error.response.data
  if (!data || typeof data !== 'object' || data.code !== 'google_not_linked') return null
  return typeof data.email === 'string' && data.email.length <= 254 ? { email: data.email } : {}
}

/** Location state is a UI hint, never authorization, and never holds a Google credential. */
export function googleExistingAccountState(state: unknown): GoogleExistingAccount | null {
  if (!state || typeof state !== 'object' || !('googleExistingAccount' in state)) return null
  const value = state.googleExistingAccount
  if (!value || typeof value !== 'object') return null
  return 'email' in value && typeof value.email === 'string' && value.email.length <= 254 ? { email: value.email } : {}
}
