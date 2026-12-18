// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

const auth = vi.hoisted(() => ({ me: null as unknown, logout: vi.fn() }))
vi.mock('../../lib/auth', () => ({ useAuth: () => auth }))
const local = vi.hoisted(() => ({ unsentSummary: vi.fn(async () => ({ active: false, pending: 0 })), clearLocalData: vi.fn(async () => {}) }))
vi.mock('../workout/localData', () => local)

import { HeaderAccount } from '../../components/headerAccount'
import { PageHeader, ScreenHeader } from '../../components/ui'
import i18n from '../../i18n'
import { useLeaveGuard } from '../../lib/leaveGuard'
import { AccountMenu } from './AccountMenu'

let host: HTMLDivElement
let root: Root
const Where = () => <i id="where">{useLocation().pathname}</i>
const open = async (path = '/trening') => {
  root = createRoot(host)
  await act(async () => root.render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <HeaderAccount.Provider value={<AccountMenu />}>
        <Routes>
          <Route path="/trening" element={<PageHeader title="Trening" />} />
          <Route path="/trening/rutine" element={<ScreenHeader title="Rutine" onBack={() => {}} />} />
          <Route path="*" element={null} />
        </Routes>
      </HeaderAccount.Provider>
    </MemoryRouter>,
  ))
}
const button = () => host.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')
const items = () => [...host.querySelectorAll('[role=menuitem]')].map((e) => e.textContent?.trim())
const click = async (element: Element | null) => { await act(async () => { (element as HTMLElement).click() }) }

beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  auth.me = { id: 'u1', email: 'marko@example.com', profile: { display_name: 'Marko Marković', is_coach: false } }
  auth.logout.mockReset()
  local.unsentSummary.mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

it('stands in the header of a main screen and of a screen with a back arrow, and opens a short menu', async () => {
  await open()
  expect(button()?.textContent).toBe('MM')
  expect(button()?.getAttribute('aria-expanded')).toBe('false')
  await click(button())
  expect(host.textContent).toContain('marko@example.com')
  expect(items()).toEqual(['Podešavanja', 'Odjavi se'])
  await click(host.querySelector('[role=menuitem]'))
  expect(host.querySelector('#where')?.textContent).toBe('/profil')
  // Another screen closes it.
  expect(host.querySelector('[role=menu]')).toBeNull()
  act(() => root.unmount())
  await open('/trening/rutine')
  expect(button()).not.toBeNull()
})

it("a coach also gets the coach's profile; logging out asks about the device's unsent workouts first", async () => {
  auth.me = { id: 'c1', email: 'ana@example.com', profile: { display_name: 'Ana', is_coach: true } }
  await open()
  await click(button())
  expect(items()).toEqual(['Podešavanja', 'Profil trenera', 'Odjavi se'])
  await click([...host.querySelectorAll('[role=menuitem]')].at(-1)!)
  expect(local.unsentSummary).toHaveBeenCalledWith('c1')
  expect(auth.logout).toHaveBeenCalled()
})

it('unsaved work on the screen is asked about before going to settings or logging out', async () => {
  const Editing = () => { useLeaveGuard(true, 'Odbaciti izmene?'); return <PageHeader title="Trening" /> }
  root = createRoot(host)
  await act(async () => root.render(
    <MemoryRouter initialEntries={['/trening']}>
      <Where />
      <HeaderAccount.Provider value={<AccountMenu />}>
        <Routes><Route path="/trening" element={<Editing />} /><Route path="*" element={null} /></Routes>
      </HeaderAccount.Provider>
    </MemoryRouter>,
  ))
  const confirm = vi.fn((_question?: string) => false)
  window.confirm = confirm
  await click(button())
  await click(host.querySelector('[role=menuitem]'))
  await click([...host.querySelectorAll('[role=menuitem]')].at(-1)!)
  expect([confirm.mock.calls.map((c) => c[0]), host.querySelector('#where')?.textContent, auth.logout.mock.calls.length]).toEqual([['Odbaciti izmene?', 'Odbaciti izmene?'], '/trening', 0])
  confirm.mockReturnValue(true)
  await click(host.querySelector('[role=menuitem]'))
  expect(host.querySelector('#where')?.textContent).toBe('/profil')
})

it('Escape and a tap outside close it; nobody logged in, no menu', async () => {
  await open()
  await click(button())
  await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })) })
  expect(host.querySelector('[role=menu]')).toBeNull()
  await click(button())
  await act(async () => { document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })) })
  expect(host.querySelector('[role=menu]')).toBeNull()
  act(() => root.unmount())
  auth.me = null
  await open()
  expect(button()).toBeNull()
})
