import { describe, expect, it } from 'vitest'

import type { CoachMessage } from '../api'
import {
  cardLink, clock, dayLabel, deliveryStatus, fileSize, firstUnreadId, isAfter, matchesFilter, nextSpeed, waveform, type MessageCard,
} from './model'
import { videoBitrate } from './video'

const message = (id: string, at: string, sender = 'coach', extra: Partial<CoachMessage> = {}): CoachMessage => ({ id, created_at: at, sender_id: sender, text: id, ...extra })

describe('how far a message has got', () => {
  const m = { created_at: '2026-12-28T10:00:00.000200Z', id: 'b' }
  it('compares to the microsecond, then by ID, and reads a time without a fraction', () => {
    expect(isAfter(m, { at: '2026-12-28T10:00:00.000100Z', id: 'z' })).toBe(true)
    expect(isAfter(m, { at: '2026-12-28T10:00:00.000300Z', id: 'a' })).toBe(false)
    expect(isAfter(m, { at: '2026-12-28T10:00:00Z', id: 'z' })).toBe(true)
    expect(isAfter(m, { at: '2026-12-28T11:00:00.000200+01:00', id: 'a' })).toBe(true)
    expect(isAfter(m, { at: m.created_at, id: 'b' })).toBe(false)
    expect(isAfter(m, null)).toBe(true)
  })
  it('is sent, then delivered, then read', () => {
    const here = { at: m.created_at, id: m.id }
    expect(deliveryStatus(m, undefined)).toBe('sent')
    expect(deliveryStatus(m, { other_delivered: here, other_read: null })).toBe('delivered')
    expect(deliveryStatus(m, { other_delivered: here, other_read: here })).toBe('read')
  })
  it('unread begins at the first message of the other side after the cursor, not at a deleted one', () => {
    const rows = [
      message('a', '2026-12-28T10:00:00Z', 'client'), message('b', '2026-12-28T10:01:00Z', 'coach'),
      message('c', '2026-12-28T10:02:00Z', 'client', { kind: 'deleted' }), message('d', '2026-12-28T10:03:00Z', 'client'),
    ]
    expect(firstUnreadId(rows, 'coach', { at: '2026-12-28T10:00:00Z', id: 'a' })).toBe('d')
    expect(firstUnreadId(rows, 'coach', null)).toBe('a')
    expect(firstUnreadId(rows, 'coach', { at: '2026-12-28T10:03:00Z', id: 'd' })).toBeNull()
  })
})

describe('what is shown', () => {
  it('names today and yesterday, and the year only when it is another one', () => {
    const now = new Date(2026, 0, 2, 9)
    const words = { today: 'Danas', yesterday: 'Juče' }
    expect(dayLabel(new Date(2026, 0, 2, 1).toISOString(), now, 'sr-Latn-RS', words)).toBe('Danas')
    expect(dayLabel(new Date(2026, 0, 1, 23).toISOString(), now, 'sr-Latn-RS', words)).toBe('Juče')
    expect(dayLabel(new Date(2025, 11, 30).toISOString(), now, 'sr-Latn-RS', words)).toContain('2025')
  })
  it('formats lengths, sizes and loudness', () => {
    expect([clock(0), clock(65_400), clock(-5)]).toEqual(['0:00', '1:05', '0:00'])
    expect([fileSize(10, 'en-GB'), fileSize(2048, 'en-GB'), fileSize(1.5 * 1024 * 1024, 'en-GB')]).toEqual(['1 KB', '2 KB', '1.5 MB'])
    expect(waveform([])).toEqual([])
    expect(waveform([0.1, 0.2])).toEqual([50, 100])
    expect(waveform(Array.from({ length: 1000 }, (_, i) => i / 1000))).toHaveLength(40)
    expect([1, 1.5, 2].map(nextSpeed)).toEqual([1.5, 2, 1])
  })
  it('a video of any allowed length fits under the limit', () => {
    for (const seconds of [1, 10, 30, 60]) expect((videoBitrate(seconds) + 48_000) * seconds / 8).toBeLessThan(4 * 1024 * 1024 * 0.95)
  })
})

describe('where a card opens', () => {
  const card = (type: MessageCard['type'], extra: Partial<MessageCard> = {}): MessageCard => ({ type, source: 's', by_coach: true, coach_id: 'C', client_id: 'K', ...extra })
  const coach = { isCoach: true, clientId: 'ana' }
  const client = { isCoach: false, clientId: 'ana' }
  it('each side opens its own copy or its own page', () => {
    expect([cardLink(card('workout'), coach), cardLink(card('workout'), client)]).toEqual(['/trening/rutine/C', '/trening/rutine/K'])
    expect([cardLink(card('workout', { by_coach: false }), coach), cardLink(card('workout', { by_coach: false }), client)])
      .toEqual(['/trener/klijenti/ana/trening/C', '/trening/istorija/K'])
    const eaten = card('meal', { by_coach: false, coach_id: null, date: '2026-12-28', meal: 'lunch' })
    expect([cardLink(eaten, coach), cardLink(eaten, client)]).toEqual(['/trener/klijenti/ana?tab=nutrition', '/ishrana/obrok?datum=2026-12-28&obrok=lunch'])
    expect([cardLink(card('week', { date: '2026-12-21' }), coach), cardLink(card('week', { date: '2026-12-21' }), client)])
      .toEqual(['/trener/klijenti/ana/nedelja?od=2026-12-21', '/napredak/nedelja?od=2026-12-21'])
  })
})

describe('conversations to answer', () => {
  const row = (sender: string | null, extra = {}) => ({ last_message: sender ? { sender_id: sender } : null, ...extra })
  it('unread, put back as unread, and those where the client wrote last', () => {
    expect(matchesFilter(row('coach', { marked_unread: true }), 'unread', 'coach')).toBe(true)
    expect(matchesFilter(row('client', { unread: 0 }), 'unread', 'coach')).toBe(false)
    expect(matchesFilter(row('client'), 'unanswered', 'coach')).toBe(true)
    expect(matchesFilter(row('coach'), 'unanswered', 'coach')).toBe(false)
    expect(matchesFilter(row(null), 'unanswered', 'coach')).toBe(false)
    expect(matchesFilter(row('client', { status: 'ended' }), 'unanswered', 'coach')).toBe(false)
  })
})
