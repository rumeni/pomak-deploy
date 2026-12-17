// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u', profile: { is_coach: false } } }) }))
vi.mock('../features/coach/inboxApi', () => ({ useUnreadTotal: () => ({ data: { total: 0 } }) }))
vi.mock('../lib/usePushSync', () => ({ usePushSync: () => {} }))

import { useAskBeforeBack } from '../lib/backNavigation'
import { useUnsavedWarning } from '../lib/useUnsavedWarning'
import { TabBar } from './TabBar'

/** A nested editor with the same guards as the routine editor. */
function Editor() {
  const [name, setName] = useState('')
  useUnsavedWarning(name !== '')
  useAskBeforeBack(name !== '', 'common.leaveUnsaved')
  return <input aria-label="name" value={name} onChange={(e) => setName(e.target.value)} />
}
function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>
}

let host: HTMLDivElement
let root: Root
const where = () => host.querySelector('[data-testid="where"]')!.textContent
const typeName = async (value: string) => {
  const input = host.querySelector<HTMLInputElement>('input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const tapTab = async (href: string) => {
  await act(async () => { host.querySelector<HTMLAnchorElement>(`a[href="${href}"]`)!.click() })
}
const touch = (type: string, x: number) => {
  const nav = host.querySelector('nav')!
  const point = { clientX: x, clientY: 800, identifier: 0, target: nav }
  const event = new Event(type, { bubbles: true, cancelable: true }) as TouchEvent
  Object.defineProperty(event, type === 'touchend' ? 'changedTouches' : 'touches', { value: [point] })
  if (type === 'touchend') Object.defineProperty(event, 'touches', { value: [] })
  nav.dispatchEvent(event)
}

beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.matchMedia = vi.fn(() => ({ matches: false })) as unknown as typeof window.matchMedia
  window.confirm = vi.fn(() => true)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root.render(
    <MemoryRouter initialEntries={['/trening/rutine/nova']}>
      <Routes>
        <Route path="/trening/rutine/nova" element={<Editor />} />
        <Route path="*" element={null} />
      </Routes>
      <Where />
      <TabBar />
    </MemoryRouter>,
  ))
  vi.spyOn(host.querySelector('nav')!, 'getBoundingClientRect').mockReturnValue({ left: 0, width: 500, top: 760, height: 70 } as DOMRect)
  Object.defineProperty(host.querySelector('nav')!, 'clientWidth', { value: 500, configurable: true })
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe('leaving a nested editor through the tab bar', () => {
  it('goes straight away when nothing is unsaved', async () => {
    const confirm = vi.mocked(window.confirm)
    await tapTab('/danas')
    expect(where()).toBe('/danas')
    expect(confirm).not.toHaveBeenCalled()
  })

  it('asks first; "cancel" keeps the draft and the page, "OK" leaves', async () => {
    await typeName('Leđa i biceps')
    const confirm = vi.mocked(window.confirm).mockReturnValueOnce(false)
    await tapTab('/danas')
    expect(confirm).toHaveBeenCalledWith('common.leaveUnsaved')
    expect(where()).toBe('/trening/rutine/nova')
    expect(host.querySelector('input')!.value).toBe('Leđa i biceps')

    confirm.mockReturnValueOnce(true)
    await tapTab('/trening') // even the tab the editor belongs to asks
    expect(where()).toBe('/trening')
  })

  it('a swipe along the dock asks the same way', async () => {
    await typeName('Noge')
    const confirm = vi.mocked(window.confirm).mockReturnValueOnce(false)
    await act(async () => { touch('touchstart', 150); touch('touchmove', 260); touch('touchend', 260) })
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(where()).toBe('/trening/rutine/nova')
    expect(host.querySelector('input')!.value).toBe('Noge')

    confirm.mockReturnValueOnce(true)
    await act(async () => { touch('touchstart', 150); touch('touchmove', 260); touch('touchend', 260) })
    expect(where()).toBe('/ishrana')
  })
})
