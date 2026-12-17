/**
 * Google sign-in. Web: the page goes to Google's account chooser and comes back to
 * /prijava/google with an ID token (OpenID Connect, guarded by `state` and `nonce`), so the
 * button stays ours and no Google script is loaded. Android: the system's Credential Manager.
 */

/** The web OAuth client's ID; without it Google sign-in is not offered at all. */
export const googleClientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined)?.trim() ?? ''

/** Whether Google sign-in is set up for this build. */
export const googleEnabled = googleClientId !== ''

/** A Google sign-in made for a confirmation on a page, handed over once. */
export interface GoogleProof { credential: string }

/** What a confirmation is for; the server issues a one-time challenge for exactly this. */
export type GoogleAction = 'link' | 'delete' | 'set_password'

export const RETURN_PATH = '/prijava/google'
const PENDING = 'pomak.google.pending'
const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth'

export type GooglePurpose =
  | { kind: 'login'; accountType?: 'client' | 'coach' }
  /**
   * A fresh sign-in that confirms `action` on `returnTo` (linking Google, deleting the account, a
   * first password), answering the server's challenge for it.
   */
  | { kind: 'confirm'; action: GoogleAction; returnTo: string }

interface Pending { state: string; nonce: string; purpose: GooglePurpose; at: number }

export type GoogleReturn =
  | { ok: true; credential: string; nonce: string; purpose: GooglePurpose }
  | { ok: false; cancelled: boolean }

function random(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/**
 * Leaves for Google's account chooser; the answer comes back to RETURN_PATH. A confirmation passes
 * the server's challenge as the nonce; a sign-in makes its own.
 */
export function startWebSignIn(purpose: GooglePurpose, language: string, nonce = random()): void {
  const pending: Pending = { state: random(), nonce, purpose, at: Date.now() }
  sessionStorage.setItem(PENDING, JSON.stringify(pending))
  const params = new URLSearchParams({
    client_id: googleClientId,
    redirect_uri: window.location.origin + RETURN_PATH,
    response_type: 'id_token',
    scope: 'openid email profile',
    nonce: pending.nonce,
    state: pending.state,
    prompt: 'select_account',
    ...(language === 'en' ? { hl: 'en' } : {}),
  })
  window.location.assign(`${AUTHORIZE}?${params}`)
}

let taken: { hash: string; answer: GoogleReturn } | null = null

/** Reads (once) what Google sent back in the address's fragment; asking again for the same answer repeats it. */
export function takeWebReturn(hash: string, now = Date.now()): GoogleReturn {
  if (taken?.hash === hash) return taken.answer
  const answer = readReturn(hash, now)
  taken = { hash, answer }
  return answer
}

function readReturn(hash: string, now: number): GoogleReturn {
  const raw = sessionStorage.getItem(PENDING)
  sessionStorage.removeItem(PENDING)
  const answer = new URLSearchParams(hash.replace(/^#/, ''))
  let pending: Pending | null = null
  try { pending = raw ? JSON.parse(raw) as Pending : null } catch { pending = null }
  // Only an answer to the request this tab started, within ten minutes.
  if (!pending || answer.get('state') !== pending.state || now - pending.at > 10 * 60_000) return { ok: false, cancelled: false }
  if (answer.get('error')) return { ok: false, cancelled: answer.get('error') === 'access_denied' }
  const credential = answer.get('id_token')
  if (!credential) return { ok: false, cancelled: false }
  return { ok: true, credential, nonce: pending.nonce, purpose: pending.purpose }
}

let nativeReady: Promise<unknown> | null = null

/** Android: the system's Google account picker (bound to `nonce` when given). Null when the person closed it. */
export async function nativeCredential(nonce?: string): Promise<string | null> {
  const { SocialLogin } = await import('@capgo/capacitor-social-login')
  // Only the ID token is needed, so skip the extra authorization screen.
  nativeReady ??= SocialLogin.initialize({ google: { webClientId: googleClientId, skipAuthOnlyAuthorizationAfterSignIn: true } })
    .catch((error: unknown) => { nativeReady = null; throw error })
  await nativeReady
  try {
    const { result } = await SocialLogin.login({ provider: 'google', options: nonce ? { nonce } : {} })
    return ('idToken' in result ? result.idToken : null) ?? null
  } catch (error) {
    if (/cancel/i.test(String((error as { message?: string })?.message ?? error))) return null
    throw error
  }
}
