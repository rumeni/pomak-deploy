import axios from 'axios'

import type { CoachInvitation } from './api'

/** The invitation "Add a client" opens on: the newest waiting one the coach can still show. */
export function pickShownInvitation(invitations: CoachInvitation[], now = Date.now()): CoachInvitation | null {
  return invitations
    .filter((invite) => invite.code && new Date(invite.expires_at).getTime() > now)
    .sort((a, b) => (b.created_at ?? b.expires_at).localeCompare(a.created_at ?? a.expires_at))[0] ?? null
}

/** Time left, rounded down to minutes; null once expired. */
export function inviteTimeLeft(expiresAt: string, now = Date.now()): { hours: number; minutes: number } | null {
  const ms = new Date(expiresAt).getTime() - now
  if (!(ms > 0)) return null
  const minutes = Math.floor(ms / 60_000)
  return { hours: Math.floor(minutes / 60), minutes: minutes % 60 }
}

export type Problem = 'invalid' | 'expired' | 'used' | 'revoked' | 'throttled' | 'already_connected' | 'has_coach' | 'other'

/** What went wrong, from the server's answer (`reason`), so each case gets its own screen. */
export function inviteProblem(error: unknown): Problem {
  if (!axios.isAxiosError(error) || !error.response) return 'other'
  if (error.response.status === 429) return 'throttled'
  const reason = (error.response.data as { reason?: unknown } | undefined)?.reason
  return typeof reason === 'string' && ['invalid', 'expired', 'used', 'revoked', 'already_connected', 'has_coach'].includes(reason)
    ? reason as Problem : 'other'
}
