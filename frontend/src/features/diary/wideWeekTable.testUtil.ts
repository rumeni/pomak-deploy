import { afterEach, beforeEach } from 'vitest'

import { WEEK_TABLE_WIDE } from './WeekTable'

/** Tests of the seven-column table: report a wide screen for its media query only. */
export function withWideWeekTable() {
  let original: typeof window.matchMedia | undefined
  beforeEach(() => {
    original = window.matchMedia
    window.matchMedia = ((query: string) => (query === WEEK_TABLE_WIDE
      ? { matches: true, media: query, addEventListener() {}, removeEventListener() {} }
      : original?.(query) ?? { matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as typeof window.matchMedia
  })
  afterEach(() => { window.matchMedia = original! })
}
