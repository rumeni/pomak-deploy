// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest'

import { watchForUpdates } from './swUpdates'

let stop: () => void = () => undefined
afterEach(() => { stop(); vi.useRealTimers() })

const visible = (state: 'visible' | 'hidden') => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  document.dispatchEvent(new Event('visibilitychange'))
}

it('looks for a new version when the app comes back after a while, not on every switch', () => {
  let clock = 0
  const update = vi.fn(async () => undefined)
  stop = watchForUpdates({ update }, () => clock)
  clock = 5 * 60_000
  visible('visible')
  expect(update).not.toHaveBeenCalled()
  clock = 40 * 60_000
  visible('hidden')
  expect(update).not.toHaveBeenCalled()
  visible('visible')
  expect(update).toHaveBeenCalledTimes(1)
  visible('visible')
  expect(update).toHaveBeenCalledTimes(1)
})

it('also looks every half hour while the app stays open', () => {
  vi.useFakeTimers()
  const update = vi.fn(async () => undefined)
  stop = watchForUpdates({ update })
  vi.advanceTimersByTime(30 * 60_000 + 1)
  expect(update).toHaveBeenCalledTimes(1)
})
