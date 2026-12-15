// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const who = vi.hoisted(() => ({ id: 'u1' }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: who.id } }) }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const { SilhouetteSetting } = await import('./SilhouetteSetting')

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  localStorage.clear()
  who.id = 'u1'
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('the body picture setting', () => {
  it('is off until turned on, and turns off again', async () => {
    root = createRoot(host)
    await act(async () => { root.render(<SilhouetteSetting />) })
    const toggle = () => host.querySelector('[role="switch"]') as HTMLButtonElement
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    await act(async () => { toggle().click() })
    expect(localStorage.getItem('pomak.silhouette.u1')).toBe('on')
    expect(toggle().getAttribute('aria-checked')).toBe('true')
    await act(async () => { toggle().click() })
    expect(localStorage.getItem('pomak.silhouette.u1')).toBeNull()
  })

  it('belongs to the account: another account on the same phone starts off', async () => {
    root = createRoot(host)
    await act(async () => { root.render(<SilhouetteSetting />) })
    await act(async () => { (host.querySelector('[role="switch"]') as HTMLButtonElement).click() })
    act(() => root.unmount())
    who.id = 'u2'
    root = createRoot(host)
    await act(async () => { root.render(<SilhouetteSetting />) })
    expect((host.querySelector('[role="switch"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('false')
    expect(localStorage.getItem('pomak.silhouette.u1')).toBe('on')
  })
})
