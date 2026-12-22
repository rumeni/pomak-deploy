import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  sync: vi.fn(async (_notice: unknown): Promise<{ restEnd: number } | undefined> => undefined),
  read: vi.fn(async (options: { restEnd: number }) => ({ restEnd: options.restEnd })),
  stop: vi.fn(async () => {}),
  cancel: vi.fn(async () => {}),
  schedule: vi.fn(async (_end: Date, _title: string, _body: string, _channel: string) => {}),
  check: vi.fn(async () => ({ display: 'granted' })),
  request: vi.fn(async () => ({ display: 'granted' })),
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android' },
  registerPlugin: () => ({ sync: mocks.sync, stop: mocks.stop, readRestEnd: mocks.read }),
}))
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: { checkPermissions: mocks.check, requestPermissions: mocks.request },
}))
vi.mock('@capacitor/app', () => ({ App: {} }))
vi.mock('../../lib/db', () => ({ db: {} }))
vi.mock('./restNotification', async (original) => ({
  ...await original<typeof import('./restNotification')>(),
  cancelRestEnd: mocks.cancel,
  scheduleRestEnd: mocks.schedule,
}))

import { nativeWorkoutFeedbackActive, reconcileNativeWorkoutNotice, type WorkoutNotice } from './nativeWorkoutNotification'

function notice(restEnd = 0): WorkoutNotice {
  return { id: 'owner:workout', name: 'Snaga', startedAt: Date.now() - 10_000, restEnd,
    inProgress: 'Trening u toku', duration: 'trajanje', rest: 'Pauza',
    doneTitle: 'Gotovo', doneBody: 'Sledeća serija', restChannel: 'Pauza',
    exercise: 'Bench press', setDetail: 'Serija 2/3 · 60 kg × 10', progressLabel: 'Serije 1/3', doneSets: 1, totalSets: 3,
    nextLabel: 'Sledeća serija', minusRest: '−15 s', plusRest: '+15 s', skipRest: 'Preskoči', openLabel: 'Nastavi trening' }
}

beforeEach(async () => {
  await reconcileNativeWorkoutNotice(null, true)
  vi.clearAllMocks()
  mocks.check.mockResolvedValue({ display: 'granted' })
  mocks.request.mockResolvedValue({ display: 'granted' })
})

describe('native active workout notification', () => {
  it('starts once, updates the rest and never schedules a duplicate legacy alarm', async () => {
    const started = notice()
    await reconcileNativeWorkoutNotice(started)
    await reconcileNativeWorkoutNotice(started)
    expect(mocks.sync).toHaveBeenCalledTimes(1)
    const resting = { ...started, restEnd: Date.now() + 30_000 }
    await reconcileNativeWorkoutNotice(resting)
    expect(mocks.sync).toHaveBeenLastCalledWith(resting)
    expect(mocks.schedule).not.toHaveBeenCalled()
    expect(nativeWorkoutFeedbackActive()).toBe(true)
    expect(nativeWorkoutFeedbackActive(new Date(resting.restEnd).toISOString())).toBe(true)
    expect(nativeWorkoutFeedbackActive(new Date(resting.restEnd + 15_000).toISOString())).toBe(false)
    await reconcileNativeWorkoutNotice(null)
    expect(mocks.stop).toHaveBeenCalled()
    expect(nativeWorkoutFeedbackActive()).toBe(false)
  })

  it('imports the effective lock-screen deadline and acknowledges only that deadline', async () => {
    const resting = notice(Date.now() + 30_000)
    const extended = resting.restEnd + 15_000
    const onRestChange = vi.fn(async (_end: number) => true)
    mocks.sync.mockResolvedValueOnce({ restEnd: extended })
    await reconcileNativeWorkoutNotice(resting, true, () => true, onRestChange)
    expect(onRestChange).toHaveBeenCalledWith(extended)
    expect(nativeWorkoutFeedbackActive(new Date(extended).toISOString())).toBe(true)
    expect(nativeWorkoutFeedbackActive(new Date(resting.restEnd).toISOString())).toBe(false)
    expect(mocks.schedule).not.toHaveBeenCalled()
  })

  it('imports a durable edit before falling back for a short deadline on restart', async () => {
    const resting = notice(Date.now() + 5000)
    const extended = resting.restEnd + 15_000
    mocks.read.mockResolvedValueOnce({ restEnd: extended })
    const onRestChange = vi.fn(async (_end: number) => true)
    await reconcileNativeWorkoutNotice(resting, true, () => true, onRestChange)
    expect(onRestChange).toHaveBeenCalledWith(extended)
    expect(mocks.sync).not.toHaveBeenCalled()
    expect(mocks.schedule).not.toHaveBeenCalled()
  })

  it('updates progress and exercise even when the rest deadline is unchanged', async () => {
    const started = notice()
    await reconcileNativeWorkoutNotice(started)
    const updated = { ...started, exercise: 'Row', doneSets: 2 }
    await reconcileNativeWorkoutNotice(updated)
    expect(mocks.sync).toHaveBeenLastCalledWith(updated)
    expect(mocks.sync).toHaveBeenCalledTimes(2)
  })

  it('falls back to the existing alarm and retries the service on resume', async () => {
    const resting = notice(Date.now() + 30_000)
    mocks.sync.mockRejectedValueOnce(new Error('foreground restricted'))
    await reconcileNativeWorkoutNotice(resting)
    expect(mocks.schedule).toHaveBeenCalledTimes(1)
    expect(nativeWorkoutFeedbackActive()).toBe(false)
    await reconcileNativeWorkoutNotice(resting, true)
    expect(nativeWorkoutFeedbackActive()).toBe(true)
    expect(mocks.schedule).toHaveBeenCalledTimes(1)
  })

  it('keeps a pending fallback until the native startup actually acknowledges', async () => {
    const resting = notice(Date.now() + 30_000)
    mocks.sync.mockRejectedValueOnce(new Error('foreground promotion failed'))
    await reconcileNativeWorkoutNotice(resting)
    vi.clearAllMocks()
    let acknowledge!: () => void
    let called!: () => void
    const started = new Promise<void>((resolve) => { called = resolve })
    mocks.sync.mockImplementationOnce(() => {
      called()
      return new Promise<undefined>((resolve) => { acknowledge = () => resolve(undefined) })
    })
    const retry = reconcileNativeWorkoutNotice(resting, true)
    await started
    expect(mocks.cancel).not.toHaveBeenCalled()
    expect(nativeWorkoutFeedbackActive(new Date(resting.restEnd).toISOString())).toBe(false)
    acknowledge()
    await retry
    expect(mocks.cancel).toHaveBeenCalledTimes(1)
    expect(nativeWorkoutFeedbackActive(new Date(resting.restEnd).toISOString())).toBe(true)
  })

  it('keeps a very short rest with the fallback rather than risking a startup timeout', async () => {
    const resting = notice(Date.now() + 5000)
    await reconcileNativeWorkoutNotice(resting)
    expect(mocks.schedule).toHaveBeenCalledTimes(1)
    expect(mocks.sync).not.toHaveBeenCalled()
    await reconcileNativeWorkoutNotice(resting, true)
    expect(mocks.schedule).toHaveBeenCalledTimes(1)
    expect(nativeWorkoutFeedbackActive()).toBe(false)
  })

  it('does not repeatedly request denied notification permission during one workout', async () => {
    mocks.check.mockResolvedValue({ display: 'prompt' })
    mocks.request.mockResolvedValue({ display: 'denied' })
    const started = notice()
    await reconcileNativeWorkoutNotice(started)
    await reconcileNativeWorkoutNotice({ ...started, restEnd: Date.now() + 30_000 })
    expect(mocks.request).toHaveBeenCalledTimes(1)
    expect(mocks.sync).not.toHaveBeenCalled()
    expect(mocks.schedule).not.toHaveBeenCalled()
  })

  it('does not start a previous account’s workout after a permission dialog', async () => {
    let current = true
    mocks.check.mockImplementationOnce(async () => { current = false; return { display: 'granted' } })
    await reconcileNativeWorkoutNotice(notice(), false, () => current)
    expect(mocks.sync).not.toHaveBeenCalled()
  })
})
