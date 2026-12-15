import { describe, expect, it } from 'vitest'

import type { Measurement } from './api'
import { changeSince, formatRecordValue, measurementPoints } from './format'

const m = (measured_on: string, value: string, created_at: string): Measurement => ({
  id: created_at, kind: 'weight', value, unit: 'kg', measured_on, note: '', created_at,
})

describe('measurementPoints', () => {
  it('jedno merenje po danu (poslednje upisano), od najstarijeg', () => {
    // Server vraća od najnovijeg
    const list = [m('2026-09-20', '80.1', 't4'), m('2026-09-20', '80.6', 't3'), m('2026-09-10', '81.0', 't2'), m('2026-09-01', '82.4', 't1')]
    expect(measurementPoints(list)).toEqual([
      { date: '2026-09-01', value: 82.4 },
      { date: '2026-09-10', value: 81 },
      { date: '2026-09-20', value: 80.1 },
    ])
  })
})

describe('formatRecordValue', () => {
  it('prikazuje jedinicu po vrsti rekorda', () => {
    expect(formatRecordValue('heaviest', '82.50', 'pon.')).toBe('82,5 kg')
    expect(formatRecordValue('most_reps', 12, 'pon.')).toBe('12 pon.')
    expect(formatRecordValue('longest_distance', 5230, 'pon.')).toBe('5,23 km')
  })
})

describe('changeSince', () => {
  const m = (measured_on: string, value: string) => ({ measured_on, value })
  const list = [m('2026-12-14', '78.0'), m('2026-12-01', '78.6'), m('2026-11-10', '79.2'), m('2026-10-01', '81.0')]
  it('compares the latest value with the first one of the period, or of all', () => {
    expect(changeSince(list, '2026-11-14')).toEqual({ change: -0.6, from: '2026-12-01' })
    expect(changeSince(list, '2026-09-14')).toEqual({ change: -3, from: '2026-10-01' })
    expect(changeSince(list, null)).toEqual({ change: -3, from: '2026-10-01' })
    expect(changeSince(list, '2026-12-10')).toBeNull()
    expect(changeSince([], null)).toBeNull()
    // Two on the first day: the later one counts, as on the chart.
    expect(changeSince([m('2026-12-14', '79'), m('2026-12-01', '80'), m('2026-12-01', '100')], null)).toEqual({ change: -1, from: '2026-12-01' })
  })
})
