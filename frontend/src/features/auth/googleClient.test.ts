// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { startWebSignIn, takeWebReturn } from './googleClient'

const PENDING = 'pomak.google.pending'

function begin(purpose: Parameters<typeof startWebSignIn>[0] = { kind: 'login', accountType: 'coach' }) {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, origin: 'https://pomak.example', assign })
  startWebSignIn(purpose, 'sr-Latn')
  const url = new URL(assign.mock.calls[0][0] as string)
  return { url, pending: JSON.parse(sessionStorage.getItem(PENDING) ?? 'null') as { state: string; nonce: string; at: number } }
}

describe('Google sign-in on the web', () => {
  beforeEach(() => {
    sessionStorage.clear()
    vi.unstubAllGlobals()
  })

  it('asks Google for an ID token bound to a fresh state and nonce, returning to the app', () => {
    const { url, pending } = begin()
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    expect(url.searchParams.get('response_type')).toBe('id_token')
    expect(url.searchParams.get('redirect_uri')).toBe('https://pomak.example/prijava/google')
    expect(url.searchParams.get('state')).toBe(pending.state)
    expect(url.searchParams.get('nonce')).toBe(pending.nonce)
    expect(pending.state).not.toBe(pending.nonce)
  })

  it('hands back the token with the nonce and purpose, only for its own request', () => {
    const { pending } = begin()
    const answer = takeWebReturn(`#state=${pending.state}&id_token=abc.def.ghi`, pending.at + 1000)
    expect(answer).toEqual({ ok: true, credential: 'abc.def.ghi', nonce: pending.nonce, purpose: { kind: 'login', accountType: 'coach' } })
    expect(sessionStorage.getItem(PENDING)).toBeNull()
  })

  it('refuses an answer to a different request or a stale one', () => {
    let { pending } = begin()
    expect(takeWebReturn(`#state=someone-else&id_token=x`, pending.at).ok).toBe(false)
    ;({ pending } = begin())
    expect(takeWebReturn(`#state=${pending.state}&id_token=y`, pending.at + 11 * 60_000).ok).toBe(false)
  })

  it('tells a closed chooser apart from a failure', () => {
    let { pending } = begin()
    expect(takeWebReturn(`#state=${pending.state}&error=access_denied`, pending.at)).toEqual({ ok: false, cancelled: true })
    ;({ pending } = begin())
    expect(takeWebReturn(`#state=${pending.state}&error=server_error`, pending.at)).toEqual({ ok: false, cancelled: false })
  })
})
