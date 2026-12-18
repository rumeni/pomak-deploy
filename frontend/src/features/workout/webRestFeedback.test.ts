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

  it('does not ring for an unexpired or stale restored rest', async () => {
    const { webRestEnded } = await import('./webRestFeedback')
    await webRestEnded('owner:workout', new Date(Date.now() + 10_000).toISOString(), 'Gotovo', '')
    await webRestEnded('owner:workout', new Date(Date.now() - 60_000).toISOString(), 'Gotovo', '')
    expect(mocks.vibrate).not.toHaveBeenCalled()
    expect(mocks.showNotification).not.toHaveBeenCalled()
  })
})
