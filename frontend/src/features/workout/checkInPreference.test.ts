// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest'

import { asksCheckIn, setAsksCheckIn } from './checkInPreference'

describe('check-in before a workout', () => {
  beforeEach(() => localStorage.clear())

  it('is asked by default and remembered per account', () => {
    expect(asksCheckIn('a')).toBe(true)
    setAsksCheckIn('a', false)
    expect(asksCheckIn('a')).toBe(false)
    expect(asksCheckIn('b')).toBe(true)
    setAsksCheckIn('a', true)
    expect(asksCheckIn('a')).toBe(true)
  })

  it('is asked when the account is not known yet', () => {
    expect(asksCheckIn(undefined)).toBe(true)
  })
})
