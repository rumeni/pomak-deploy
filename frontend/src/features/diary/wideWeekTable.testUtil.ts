import { afterEach, beforeEach } from 'vitest'

import { WEEK_TABLE_WIDE } from './WeekTable'

/** What the week plan's media query answers; a test can switch to a phone with `screen.wide = false`. */
export const weekTableScreen = { wide: true }

/** Tests of the seven-column table: report a wide screen for its media query only. */
export function withWideWeekTable() {
  let original: typeof window.matchMedia | undefined
  beforeEach(() => {
    weekTableScreen.wide = true
    original = window.matchMedia
    window.matchMedia = ((query: string) => (query === WEEK_TABLE_WIDE
      ? { matches: weekTableScreen.wide, media: query, addEventListener() {}, removeEventListener() {} }
      : original?.(query) ?? { matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as typeof window.matchMedia
  })
  afterEach(() => { window.matchMedia = original! })
}
