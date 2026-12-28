import type { CoachMessage } from '../api'

/** What a message mainly is; servers before the new conversation sent no `kind`. */
export type MessageKind = 'text' | 'image' | 'voice' | 'video' | 'document' | 'card' | 'deleted'
export type CardType = 'exercise' | 'workout' | 'program' | 'nutrition_plan' | 'meal' | 'food' | 'booking' | 'week' | 'measurement' | 'photo'
export const CARD_TYPES: CardType[] = ['exercise', 'workout', 'program', 'nutrition_plan', 'meal', 'food', 'booking', 'week', 'measurement', 'photo']
export const REACTIONS = ['❤️', '😂', '👍', '🔥', '💪'] as const

export interface MessageFile {
  id: string
  kind: 'voice' | 'video' | 'document'
  name: string
  size: number
  content_type: string
  duration_ms: number | null
  waveform: number[]
}

/** The facts on a card; which ones there are depends on its type. */
export interface CardFacts {
  type: CardType
  name?: string
  name_en?: string
  date?: string
  muscle?: string
  exercises?: number
  minutes?: number
  weeks?: number
  meal?: string
  kcal?: string | null
  protein_g?: string | null
  carbs_g?: string | null
  fat_g?: string | null
  items?: { name: string; name_en: string; grams: string | null }[]
  more?: number
  measure?: string
  value?: string
  unit?: string
  pose?: string
}
/** One thing the picker offers. */
export type CardOption = CardFacts & { id: string }
/** A card in a message: the ID each side opens. */
export type MessageCard = CardFacts & { source: string; by_coach: boolean; coach_id: string | null; client_id: string }

export interface QuotedMessage { id: string; sender_id: string; text: string; kind: MessageKind }
export interface Cursor { at: string; id: string }
export type DeliveryStatus = 'sent' | 'delivered' | 'read'

export function messageKind(message: CoachMessage): MessageKind {
  return message.kind ?? (message.image ? 'image' : 'text')
}

/** The words of a message: not the stand-in text older apps show for a voice message or a card. */
export function messageBody(message: CoachMessage): string {
  return message.body ?? message.text
}

/** Microseconds since 1970: `Date` keeps only thousandths, and the server's cursors are finer. */
function micros(iso: string): number {
  const fraction = /\.(\d+)/.exec(iso)?.[1] ?? ''
  return Math.floor(Date.parse(iso) / 1000) * 1e6 + Number(fraction.padEnd(6, '0').slice(0, 6))
}

export function isAfter(a: { created_at: string; id: string }, cursor: Cursor | null | undefined): boolean {
  if (!cursor) return true
  const [x, y] = [micros(a.created_at), micros(cursor.at)]
  return x === y ? a.id > cursor.id : x > y
}

/** One's own message: how far it has got on the other side. */
export function deliveryStatus(message: { created_at: string; id: string }, state: { other_read?: Cursor | null; other_delivered?: Cursor | null } | undefined): DeliveryStatus {
  if (state?.other_read && !isAfter(message, state.other_read)) return 'read'
  if (state?.other_delivered && !isAfter(message, state.other_delivered)) return 'delivered'
  return 'sent'
}

/** The first message of the other side after this side's read cursor: where "unread" begins. */
export function firstUnreadId(messages: CoachMessage[], selfId: string, read: Cursor | null): string | null {
  return messages.find((m) => m.sender_id !== selfId && messageKind(m) !== 'deleted' && isAfter(m, read))?.id ?? null
}

/** The local calendar day of a message, to group by. */
export function dayKey(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

export function dayLabel(iso: string, now: Date, locale: string, words: { today: string; yesterday: string }): string {
  const day = new Date(iso)
  if (dayKey(iso) === dayKey(now.toISOString())) return words.today
  if (dayKey(iso) === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toISOString())) return words.yesterday
  return day.toLocaleDateString(locale, {
    weekday: 'long', day: 'numeric', month: 'long', ...(day.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  })
}

/** 65000 -> "1:05" */
export function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

export function fileSize(bytes: number, locale: string): string {
  const [value, unit] = bytes >= 1024 * 1024 ? [bytes / 1024 / 1024, 'MB'] : [Math.max(1, bytes / 1024), 'KB']
  return `${value.toLocaleString(locale, { maximumFractionDigits: unit === 'MB' ? 1 : 0 })} ${unit}`
}

/** Loudness samples squeezed into `bars` values from 0 to 100, scaled so quiet speech is still seen. */
export function waveform(samples: number[], bars = 40): number[] {
  const n = Math.min(bars, samples.length)
  const peak = Math.max(...samples, 0.02)
  return Array.from({ length: n }, (_, i) => {
    const from = Math.floor(i * samples.length / n)
    const to = Math.floor((i + 1) * samples.length / n)
    return Math.round(Math.max(...samples.slice(from, to)) / peak * 100)
  })
}

/** The next speed of a voice message. */
export function nextSpeed(speed: number): number {
  return speed === 1 ? 1.5 : speed === 1.5 ? 2 : 1
}

/** Where a card opens for this side of the conversation. */
export function cardLink(card: MessageCard, side: { isCoach: boolean; clientId: string }): string {
  const id = encodeURIComponent((side.isCoach ? card.coach_id : card.client_id) ?? '')
  const client = `/trener/klijenti/${side.clientId}`
  switch (card.type) {
    case 'exercise': return `/napredak/vezba/${id}`
    case 'workout':
      if (card.by_coach) return `/trening/rutine/${id}`
      return side.isCoach ? `${client}/trening/${id}` : `/trening/istorija/${id}`
    case 'program': return side.isCoach ? `${client}/program/${id}` : `/trening/od-trenera/${id}`
    case 'nutrition_plan': return side.isCoach ? `${client}/ishrana` : '/ishrana/plan'
    case 'meal':
      if (card.by_coach) return `/ishrana/obroci/${id}`
      return side.isCoach ? `${client}?tab=nutrition` : `/ishrana/obrok?datum=${card.date}&obrok=${card.meal}`
    case 'food': return `/ishrana/namirnice/${id}`
    case 'booking': return side.isCoach ? '/trener/kalendar' : '/trener'
    case 'week': return side.isCoach ? `${client}/nedelja?od=${card.date}` : `/napredak/nedelja?od=${card.date}`
    case 'measurement': return side.isCoach ? `${client}?tab=progress` : `/napredak/merenja?vrsta=${card.measure}`
    case 'photo': return side.isCoach ? `${client}?tab=progress` : '/napredak/merenja'
  }
}

export type InboxFilter = 'all' | 'unread' | 'unanswered'

/** Conversations to answer: unread ones, or those where the client wrote last. */
export function matchesFilter(c: { unread?: number; marked_unread?: boolean; status?: string; last_message: { sender_id: string } | null }, filter: InboxFilter, selfId: string): boolean {
  if (filter === 'unread') return !!c.unread || !!c.marked_unread
  if (filter === 'unanswered') return c.status !== 'ended' && !!c.last_message && c.last_message.sender_id !== selfId
  return true
}
