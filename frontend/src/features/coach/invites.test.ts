// @vitest-environment happy-dom
import { AxiosError, AxiosHeaders } from 'axios'
import { afterEach, describe, expect, it } from 'vitest'

import { appIntentLink } from './appLinks'
import { inviteProblem, inviteTimeLeft, pickShownInvitation } from './inviteState'
import {
  formatInviteCode, inviteCodeFromUrl, inviteLink, normalizeInviteCode, peekPendingInvite, savePendingInvite,
  takePendingInvite,
} from './workspace'

const WEB = 'https://pomak-web.vercel.app'

afterEach(() => localStorage.clear())

describe('invite codes', () => {
  it('read the same typed, pasted or scanned', () => {
    expect(normalizeInviteCode('abcd-2345')).toBe('ABCD2345')
    expect(normalizeInviteCode(' ABCD 2345 ')).toBe('ABCD2345')
    // Like the server: O is 0, I and L are 1.
    expect(normalizeInviteCode('OIL0-2345')).toBe('0110' + '2345')
    expect(normalizeInviteCode(`${WEB}/povezi/ABCD2345`)).toBe('ABCD2345')
    expect(normalizeInviteCode(`${WEB}/povezi/abcd-2345?utm=x#y`)).toBe('ABCD2345')
    expect(normalizeInviteCode('abcdef0123456789')).toBe('ABCDEF0123456789')
  })

  it('refuse anything else', () => {
    for (const bad of ['', 'ABC', 'ABCD23456', 'ABCD-23U5', 'https://example.com/menu', `${WEB}/povezi/%E0%A4%A`, 'A'.repeat(400)]) {
      expect(normalizeInviteCode(bad)).toBeNull()
    }
  })

  it('are shown in two halves and linked to the web app', () => {
    expect(formatInviteCode('ABCD2345')).toBe('ABCD-2345')
    expect(formatInviteCode('ABCDEF0123456789')).toBe('ABCDEF0123456789')
    expect(inviteLink(`${WEB}/`, 'ABCD2345')).toBe(`${WEB}/povezi/ABCD2345`)
  })

  it('come out of app links only', () => {
    expect(inviteCodeFromUrl(`${WEB}/povezi/ABCD2345`)).toBe('ABCD2345')
    expect(inviteCodeFromUrl('pomak://povezi/abcd2345')).toBe('ABCD2345')
    expect(inviteCodeFromUrl(`${WEB}/treneri`)).toBeNull()
    expect(inviteCodeFromUrl('ABCD2345')).toBeNull()
  })

  it('the Android browser link opens the app, else stays on the web', () => {
    const link = appIntentLink('ABCD2345', WEB)
    expect(link).toMatch(/^intent:\/\/povezi\/ABCD2345#Intent;scheme=pomak;package=rs\.pomak\.app;/)
    expect(decodeURIComponent(link)).toContain(`S.browser_fallback_url=${WEB}/povezi/ABCD2345`)
  })
})

describe('an invitation kept across sign-up', () => {
  it('survives in localStorage and is used once', () => {
    savePendingInvite('ABCD2345')
    expect(peekPendingInvite()).toBe('ABCD2345')
    expect(peekPendingInvite()).toBe('ABCD2345')
    expect(takePendingInvite()).toBe('ABCD2345')
    expect(takePendingInvite()).toBeNull()
  })

  it('is forgotten after a day, like the invitation itself', () => {
    const now = Date.parse('2026-12-09T10:00:00Z')
    savePendingInvite('ABCD2345', now)
    expect(peekPendingInvite(now + 23 * 3600_000)).toBe('ABCD2345')
    expect(peekPendingInvite(now + 25 * 3600_000)).toBeNull()
    expect(localStorage.length).toBe(0)
  })

  it('ignores something broken in storage', () => {
    localStorage.setItem('pomak.pendingInvite', '{not json')
    expect(peekPendingInvite()).toBeNull()
    localStorage.setItem('pomak.pendingInvite', JSON.stringify({ code: 'x', at: Date.now() }))
    expect(takePendingInvite()).toBeNull()
  })
})

describe('the coach’s invitation screen', () => {
  const now = Date.parse('2026-12-09T10:00:00Z')
  const invite = (id: string, created: string, hours: number, code = 'ABCD2345') => ({
    id, code, created_at: created, expires_at: new Date(now + hours * 3600_000).toISOString(),
  })

  it('opens on the newest invitation that can still be shown', () => {
    const list = [
      invite('old', '2026-12-09T08:00:00Z', 22),
      invite('new', '2026-12-09T09:00:00Z', 23),
      invite('hidden', '2026-12-09T09:30:00Z', 23, ''),
      invite('expired', '2026-12-09T09:45:00Z', -1),
    ]
    expect(pickShownInvitation(list, now)?.id).toBe('new')
    expect(pickShownInvitation([], now)).toBeNull()
  })

  it('counts the time left down to the minute', () => {
    expect(inviteTimeLeft(new Date(now + (23 * 60 + 59) * 60_000 + 30_000).toISOString(), now)).toEqual({ hours: 23, minutes: 59 })
    expect(inviteTimeLeft(new Date(now + 90_000).toISOString(), now)).toEqual({ hours: 0, minutes: 1 })
    expect(inviteTimeLeft(new Date(now).toISOString(), now)).toBeNull()
  })
})

describe('why an invitation did not work', () => {
  const failure = (status: number, data: unknown) =>
    new AxiosError('x', 'ERR', undefined, undefined, { status, data, statusText: '', headers: {}, config: { headers: new AxiosHeaders() } })

  it('follows the server’s reason', () => {
    for (const reason of ['invalid', 'expired', 'used', 'revoked', 'already_connected', 'has_coach'] as const) {
      expect(inviteProblem(failure(400, { code: 'x', reason }))).toBe(reason)
    }
    expect(inviteProblem(failure(429, { detail: 'x' }))).toBe('throttled')
    expect(inviteProblem(failure(400, { code: ['format'] }))).toBe('other')
    expect(inviteProblem(new AxiosError('offline'))).toBe('other')
    expect(inviteProblem(new Error('x'))).toBe('other')
  })
})
