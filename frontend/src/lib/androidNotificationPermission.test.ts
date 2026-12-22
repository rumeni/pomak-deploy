import { beforeEach, describe, expect, it, vi } from 'vitest'
const native = vi.hoisted(() => ({
  check: vi.fn(async () => ({ display: 'prompt' })),
  request: vi.fn(async () => ({ display: 'granted' })),
}))
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: { checkPermissions: native.check, requestPermissions: native.request },
}))

import {
  notificationSetupDeclined, requestAndroidNotificationPermission, setNotificationSetupDeclined, shouldOfferNotificationSetup,
} from './androidNotificationPermission'

beforeEach(() => {
  vi.clearAllMocks()
  native.check.mockResolvedValue({ display: 'prompt' })
  native.request.mockResolvedValue({ display: 'granted' })
})

describe('Android notification permission', () => {
  it('shares a single prompt between startup, messages and an active workout', async () => {
    const first = requestAndroidNotificationPermission()
    const second = requestAndroidNotificationPermission()
    expect(first).toBe(second)
    await expect(first).resolves.toBe('granted')
    expect(native.request).toHaveBeenCalledTimes(1)
  })

  it('does not reprompt after a permanent denial or when already granted', async () => {
    native.check.mockResolvedValueOnce({ display: 'denied' }).mockResolvedValueOnce({ display: 'granted' })
    await expect(requestAndroidNotificationPermission()).resolves.toBe('denied')
    await expect(requestAndroidNotificationPermission()).resolves.toBe('granted')
    expect(native.request).not.toHaveBeenCalled()
  })

  it('offers FCM registration after workout permission was already granted, but not after opt-out', () => {
    expect(shouldOfferNotificationSetup('granted', true, false, false)).toBe(true)
    expect(shouldOfferNotificationSetup('granted', true, true, false)).toBe(false)
    expect(shouldOfferNotificationSetup('granted', false, false, false)).toBe(false)
    expect(shouldOfferNotificationSetup('prompt', false, false, false)).toBe(true)
    expect(shouldOfferNotificationSetup('granted', true, false, true)).toBe(false)
    expect(shouldOfferNotificationSetup('denied', true, false, false)).toBe(false)
  })

  it('remembers later and opt-outs independently by account', () => {
    setNotificationSetupDeclined('a', true)
    expect(notificationSetupDeclined('a')).toBe(true)
    expect(notificationSetupDeclined('b')).toBe(false)
    setNotificationSetupDeclined('a', false)
    expect(notificationSetupDeclined('a')).toBe(false)
  })
})
