// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({
  listener: null as null | ((event: { url: string }) => void),
  launch: undefined as undefined | { url: string },
}))

vi.mock('@capacitor/app', () => ({
  App: {
    addListener: vi.fn(async (_name: string, callback: (event: { url: string }) => void) => {
      native.listener = callback
      return { remove: vi.fn() }
    }),
    getLaunchUrl: vi.fn(async () => native.launch),
  },
}))

const { listenForAppLinks } = await import('./appLinks')

describe('invite links in the Android app', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/danas')
    native.launch = undefined
  })

  it('a link tapped in Viber or WhatsApp opens the confirmation', async () => {
    const moves: string[] = []
    window.addEventListener('popstate', () => moves.push(window.location.pathname))
    await listenForAppLinks()
    native.listener!({ url: 'https://pomak-web.vercel.app/povezi/abcd-2345' })
    expect(window.location.pathname).toBe('/povezi/ABCD2345')
    native.listener!({ url: 'pomak://povezi/WXYZ6789' })
    expect(window.location.pathname).toBe('/povezi/WXYZ6789')
    expect(moves).toEqual(['/povezi/ABCD2345', '/povezi/WXYZ6789'])
  })

  it('the link that started the app is followed too', async () => {
    native.launch = { url: 'https://pomak-web.vercel.app/povezi/ABCD2345' }
    await listenForAppLinks()
    expect(window.location.pathname).toBe('/povezi/ABCD2345')
  })

  it('a workout notification opens the active workout while the app is running', async () => {
    await listenForAppLinks()
    native.listener!({ url: 'pomak://workout/active' })
    expect(window.location.pathname).toBe('/trening/aktivan')
  })

  it('a workout notification opens the active workout on cold launch', async () => {
    native.launch = { url: 'pomak://workout/active' }
    await listenForAppLinks()
    expect(window.location.pathname).toBe('/trening/aktivan')
  })

  it('other links change nothing', async () => {
    await listenForAppLinks()
    native.listener!({ url: 'https://pomak-web.vercel.app/treneri' })
    native.listener!({ url: 'https://pomak-web.vercel.app/povezi/nope!' })
    expect(window.location.pathname).toBe('/danas')
  })
})
