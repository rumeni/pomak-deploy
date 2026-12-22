// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  fcm: true, supports: true, registered: false, permission: 'prompt',
  enable: vi.fn(async (_config: unknown) => 'on'),
  request: vi.fn(async () => ({ display: 'granted' })),
  openSettings: vi.fn(async () => undefined),
  resume: null as (() => void) | null,
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: () => 'android' },
  registerPlugin: () => ({ openNotificationSettings: state.openSettings }),
}))
vi.mock('@capacitor/local-notifications', () => ({
  LocalNotifications: {
    checkPermissions: async () => ({ display: state.permission }),
    requestPermissions: state.request,
  },
}))
vi.mock('@capacitor/app', () => ({
  App: { addListener: async (_event: string, fn: () => void) => { state.resume = fn; return { remove: async () => {} } } },
}))
vi.mock('../../lib/api', () => ({
  api: { get: async () => ({ data: { fcm: state.fcm, web_public_key: null } }) },
  errorMessage: (error: Error) => error.message,
}))
vi.mock('../../lib/push', () => ({
  pushSupported: () => state.supports,
  pushRegisteredFor: () => state.registered,
  enablePush: state.enable,
  PushAborted: class extends Error {},
}))

import i18n from '../../i18n'
import { setNotificationSetupDeclined } from '../../lib/androidNotificationPermission'
import { AndroidNotificationPermissionSetting, NotificationSetup } from './NotificationSetup'

let root: Root
let host: HTMLDivElement
let qc: QueryClient
const settle = async () => {
  for (let i = 0; i < 6; i++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)) })
}
async function render(eligible = true, profile = false) {
  await act(async () => root.render(<QueryClientProvider client={qc}>
    {profile ? <AndroidNotificationPermissionSetting /> : <NotificationSetup ownerId="a" eligible={eligible} />}
  </QueryClientProvider>))
  await settle()
}
async function click(label: string) {
  const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === i18n.t(label))
  if (!button) throw new Error('Button missing: ' + label)
  await act(async () => button.click())
  await settle()
}
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.clearAllMocks()
  state.fcm = state.supports = true
  state.registered = false
  state.permission = 'prompt'
  setNotificationSetupDeclined('a', false)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})
afterEach(async () => {
  await act(async () => root.unmount())
  qc.clear()
  host.remove()
  vi.unstubAllGlobals()
})

describe('notification onboarding', () => {
  it('shows four useful categories and opts in through account-scoped push registration', async () => {
    await render()
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
    expect(host.querySelectorAll('li')).toHaveLength(4)
    expect(state.enable).not.toHaveBeenCalled()
    await click('push.allow')
    expect(state.enable).toHaveBeenCalledWith({ fcm: true, web_public_key: null })
    expect(state.request).not.toHaveBeenCalled()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })
  it('does not interrupt a nested screen or an account that already enabled push', async () => {
    await render(false)
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    state.permission = 'granted'
    state.registered = true
    await act(async () => { state.resume?.() })
    await render()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
  })
  it('remembers maybe later even after remounting, with no request or registration', async () => {
    await render()
    await click('push.later')
    await render(false)
    await render()
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(state.request).not.toHaveBeenCalled()
    expect(state.enable).not.toHaveBeenCalled()
  })
  it('offers only local workout alerts in the non-Firebase debug build', async () => {
    state.supports = false
    await render()
    expect(host.querySelectorAll('li')).toHaveLength(1)
    expect(host.textContent).toContain(i18n.t('push.setupFeatures.workout.title'))
    await click('push.allow')
    expect(state.request).toHaveBeenCalledTimes(1)
    expect(state.enable).not.toHaveBeenCalled()
  })
  it('opens settings for denied permissions and refreshes after returning', async () => {
    state.permission = 'denied'
    await render(true, true)
    expect(host.textContent).toContain(i18n.t('push.androidDisabled'))
    await click('push.systemSettings')
    expect(state.openSettings).toHaveBeenCalledTimes(1)
    state.permission = 'granted'
    await act(async () => { state.resume?.() })
    await settle()
    expect(host.textContent).toContain(i18n.t('push.androidEnabled'))
  })
})
