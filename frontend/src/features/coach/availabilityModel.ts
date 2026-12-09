/** How open a coach is to new clients: informative, not a calendar of free slots. */
export type AvailabilityStatus = 'open' | 'limited' | 'waitlist' | 'closed'

export const AVAILABILITY: AvailabilityStatus[] = ['open', 'limited', 'waitlist', 'closed']

export interface Availability {
  status: AvailabilityStatus
  /** Only with "limited": places left, when the coach gave a number. */
  open_spots: number | null
  note: string
}

/** Older servers send only accepting_clients: read it as open or closed. */
export function availabilityOf(coach: { availability?: Availability; accepting_clients?: boolean }): Availability {
  return coach.availability ?? { status: coach.accepting_clients === false ? 'closed' : 'open', open_spots: null, note: '' }
}

/** Tailwind classes for the status dot (green open, amber limited or waiting, grey closed). */
export const DOT: Record<AvailabilityStatus, string> = {
  open: 'bg-emerald-500', limited: 'bg-amber-500', waitlist: 'bg-amber-500', closed: 'bg-muted',
}
