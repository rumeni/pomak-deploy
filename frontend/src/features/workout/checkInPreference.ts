// Whether "How are you today?" opens before each workout. Kept on this device, per account; it can
// always be filled in from the top of the workout, and asked for again from there.
const KEY = 'pomak.checkIn.skip.'

export function asksCheckIn(ownerId: string | null | undefined): boolean {
  if (!ownerId) return true
  try { return localStorage.getItem(KEY + ownerId) !== '1' } catch { return true }
}

export function setAsksCheckIn(ownerId: string, ask: boolean): void {
  try {
    if (ask) localStorage.removeItem(KEY + ownerId)
    else localStorage.setItem(KEY + ownerId, '1')
  } catch { /* private mode: asked again next time */ }
}
