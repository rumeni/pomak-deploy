// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  resume: vi.fn(async () => {}),
  start: vi.fn(), stop: vi.fn(), vibrate: vi.fn(), showNotification: vi.fn(async () => {}),
}))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }))
vi.mock('../../lib/db', () => ({ db: {} }))

class FakeAudioContext {
  state = 'suspended'
  currentTime = 10
  destination = {}
  async resume() {
    await mocks.resume()
    this.state = 'running'
  }
  createOscillator() { return { frequency: { value: 0 }, connect: vi.fn(), disconnect: vi.fn(), start: mocks.start, stop: mocks.stop } }
  createGain() {
    return { connect: vi.fn(), disconnect: vi.fn(), gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() } }
  }
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubGlobal('AudioContext', FakeAudioContext)
  vi.stubGlobal('navigator', { vibrate: mocks.vibrate, serviceWorker: { getRegistration: async () => ({ showNotification: mocks.showNotification }) } })
  vi.stubGlobal('Notification', { permission: 'granted' })
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('web workout rest feedback', () => {
  it('unlocks audio on a gesture, plays the two-note cue once and vibrates', async () => {
    const { unlockWebRestAudio, webRestEnded } = await import('./webRestFeedback')
    unlockWebRestAudio()
    await Promise.resolve()
    const end = new Date(Date.now() - 100).toISOString()
    await webRestEnded('owner:workout', end, 'Gotovo', 'Sledeća serija')
    await webRestEnded('owner:workout', end, 'Gotovo', 'Sledeća serija')
    expect(mocks.resume).toHaveBeenCalledTimes(1)
    expect(mocks.start).toHaveBeenCalledTimes(2)
    expect(mocks.stop).toHaveBeenCalledTimes(2)
    expect(mocks.vibrate).toHaveBeenCalledTimes(1)
    expect(mocks.showNotification).not.toHaveBeenCalled()
  })

  it('when the page is hidden and permission is granted, posts one browser notification', async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    const { webRestEnded } = await import('./webRestFeedback')
    const end = new Date(Date.now() - 100).toISOString()
    await webRestEnded('owner:workout', end, 'Gotovo', 'Sledeća serija')
    await webRestEnded('owner:workout', end, 'Gotovo', 'Sledeća serija')
    expect(mocks.showNotification).toHaveBeenCalledTimes(1)
    expect(mocks.showNotification).toHaveBeenCalledWith('Gotovo', expect.objectContaining({ data: { url: '/trening/aktivan' } }))
    expect(mocks.start).not.toHaveBeenCalled()
    expect(mocks.vibrate).not.toHaveBeenCalled()
  })

  it('plays three preparation ticks, deduplicates synced snapshots, then uses the existing final cue', async () => {
    vi.useFakeTimers()
    const { unlockWebRestAudio, createWebRestCountdown, webRestEnded } = await import('./webRestFeedback')
    unlockWebRestAudio()
    await Promise.resolve()
    const countdown = createWebRestCountdown()
    const end = new Date(Date.now() + 5000).toISOString()
    countdown.sync('owner:workout', end, () => true)
    await vi.advanceTimersByTimeAsync(2000)
    expect(mocks.start).toHaveBeenCalledTimes(1)
    countdown.sync('owner:workout', end, () => true)
    expect(mocks.start).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(mocks.start).toHaveBeenCalledTimes(3)
    await vi.advanceTimersByTimeAsync(1000)
    await webRestEnded('owner:workout', end, 'Gotovo', '')
    expect(mocks.start).toHaveBeenCalledTimes(5)
    expect(mocks.vibrate).toHaveBeenCalledTimes(1)
  })

  it('cancels skipped and replaced preparation deadlines', async () => {
    vi.useFakeTimers()
    const { unlockWebRestAudio, createWebRestCountdown } = await import('./webRestFeedback')
    unlockWebRestAudio()
    await Promise.resolve()
    const countdown = createWebRestCountdown()
    const now = Date.now()
    countdown.sync('owner:w', new Date(now + 4000).toISOString(), () => true)
    countdown.sync('owner:w', new Date(now + 9000).toISOString(), () => true)
    await vi.advanceTimersByTimeAsync(4000)
    expect(mocks.start).not.toHaveBeenCalled()
    countdown.sync('owner:w', null, () => true)
    await vi.advanceTimersByTimeAsync(9000)
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('drops late and stale preparation cues rather than bunching them up', async () => {
    vi.useFakeTimers()
    const { unlockWebRestAudio, createWebRestCountdown } = await import('./webRestFeedback')
    unlockWebRestAudio()
    await Promise.resolve()
    const countdown = createWebRestCountdown()
    countdown.sync('owner:w', new Date(Date.now() + 200).toISOString(), () => true)
    expect(mocks.start).not.toHaveBeenCalled()
    countdown.sync('owner:w', new Date(Date.now() + 3000).toISOString(), () => false)
    await vi.advanceTimersByTimeAsync(3000)
    expect(mocks.start).not.toHaveBeenCalled()
  })

  it('does not ring for an unexpired or stale restored rest', async () => {
    const { webRestEnded } = await import('./webRestFeedback')
    await webRestEnded('owner:workout', new Date(Date.now() + 10_000).toISOString(), 'Gotovo', '')
    await webRestEnded('owner:workout', new Date(Date.now() - 60_000).toISOString(), 'Gotovo', '')
    expect(mocks.vibrate).not.toHaveBeenCalled()
    expect(mocks.showNotification).not.toHaveBeenCalled()
  })
})
