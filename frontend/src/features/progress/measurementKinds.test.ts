// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest'

import { GOAL_KINDS, MEASUREMENT_KINDS } from './api'

describe('measurement kinds', () => {
  it('offers the usual body measurements without the neck', () => {
    expect(MEASUREMENT_KINDS).toEqual(['weight', 'waist', 'chest', 'hips', 'arm', 'thigh'])
    expect(GOAL_KINDS).not.toContain('neck')
  })
})
