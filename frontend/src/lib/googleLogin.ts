import i18n, { toServerLanguage, type Language } from '../i18n'
import { api, revokePendingWebLogout } from './api'
import { tokens } from './tokens'

/** Sign in (or up) with a Google ID token, keeping the same offline-logout rule as a password login. */
export async function performGoogleLogin(credential: string, accountType?: 'client' | 'coach', nonce?: string): Promise<void> {
  const previousLogout = tokens.pendingWebLogout()
  if (previousLogout) {
    try {
      await revokePendingWebLogout()
    } catch {
      // The server revokes the previous refresh cookie before it writes the new one.
    }
  }
  const { data } = await api.post('/auth/google/', {
    credential,
    // The log-in screen does not ask for the kind of account, so it never makes one.
    ...(accountType ? { account_type: accountType } : { existing_only: true }),
    // The web's sign-in carries the nonce it asked Google for; the server checks they match.
    ...(nonce ? { nonce } : {}),
    language: toServerLanguage(i18n.language as Language),
  })
  if (previousLogout) tokens.completeWebLogout(previousLogout)
  await tokens.set(data.access, data.refresh ?? null)
}
