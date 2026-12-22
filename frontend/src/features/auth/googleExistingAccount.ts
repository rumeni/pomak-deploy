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

/** A verified Google account without a POMAK account: the kind of account is chosen on sign-up. */
export function googleNoAccount(error: unknown): boolean {
  return axios.isAxiosError(error) && error.response?.status === 409
    && (error.response.data as { code?: unknown } | null)?.code === 'google_no_account'
}

/** Sign-up opened after such a log-in attempt (a UI hint only). */
export const SIGN_UP_WITH_GOOGLE = { googleNoAccount: true } as const
export const fromGoogleLogin = (state: unknown): boolean => !!state && typeof state === 'object' && 'googleNoAccount' in state && state.googleNoAccount === true
