/** A coach's public profile link and the ways to share it. Pure helpers, tested on their own. */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isCoachId(value: string | undefined | null): value is string {
  return !!value && UUID.test(value)
}

/** The short link people share: the server answers it with preview tags, then opens the profile. */
export function publicProfileUrl(origin: string, coachId: string): string {
  return `${origin.replace(/\/$/, '')}/t/${coachId}`
}

/** The picture of a listed coach, readable without an account. */
export function publicPhotoPath(coach: { id: string; photo?: string | null }): string | null {
  return coach.photo && coach.id ? `/public/coaches/${coach.id}/photo/?v=${encodeURIComponent(coach.photo)}` : null
}

export type ShareChannel = 'whatsapp' | 'viber' | 'sms'

/** Links that open the app with the message ready; the person still chooses whom to send it to. */
export function shareLink(channel: ShareChannel, text: string, url: string): string {
  const message = encodeURIComponent(`${text} ${url}`)
  switch (channel) {
    case 'whatsapp': return `https://wa.me/?text=${message}`
    case 'viber': return `viber://forward?text=${message}`
    // "?&body=" works on both Android and iOS messaging apps.
    case 'sms': return `sms:?&body=${message}`
  }
}

const PENDING_COACH = 'pomak.pendingCoach'
const PENDING_TTL_MS = 24 * 60 * 60 * 1000

/**
 * The profile someone opened from a shared link before logging in: after signing in or up (and
 * onboarding) they come back to it. Only remembers where to go; never sends a request by itself.
 */
export function savePendingCoach(coachId: string, now = Date.now()): void {
  if (!isCoachId(coachId)) return
  try { localStorage.setItem(PENDING_COACH, JSON.stringify({ id: coachId, at: now })) } catch { /* the profile can be found again */ }
}

export function takePendingCoach(now = Date.now()): string | null {
  try {
    const raw = localStorage.getItem(PENDING_COACH)
    localStorage.removeItem(PENDING_COACH)
    if (!raw) return null
    const saved = JSON.parse(raw) as { id?: unknown; at?: unknown }
    if (typeof saved.id !== 'string' || typeof saved.at !== 'number' || now - saved.at > PENDING_TTL_MS || now < saved.at - 60_000) return null
    return isCoachId(saved.id) ? saved.id : null
  } catch {
    return null
  }
}
