// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

const profile = vi.hoisted(() => ({ sex: 'male', birth_date: '1998-04-27', height_cm: '180', training_experience: 'intermediate' }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1', profile } }) }))
vi.mock('../../lib/api', () => ({ api: { get: vi.fn() } }))
vi.mock('./api', async (original) => ({
  ...await original<typeof import('./api')>(),
  useLatestWeight: () => ({ data: { id: 'weight', value: '75', measured_on: '2026-12-15' }, isLoading: false }),
  useSaveTarget: () => ({ isPending: false }),
}))

import i18n from '../../i18n'
import { TargetSetupPage } from './TargetSetupPage'

let host: HTMLDivElement
let root: Root
const open = async () => {
  await act(async () => root.render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><TargetSetupPage /></MemoryRouter></QueryClientProvider>))
}
const special = () => [...host.querySelectorAll('fieldset')].find(f => f.textContent?.includes('poremećaj ishrane'))!
const tap = async (text: string) => {
  await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === text)!.click())
}
beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  profile.sex = 'male'
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

it('keeps the health screening but excludes pregnancy and breastfeeding for men', async () => {
  await open()
  expect(special().textContent).toContain('Da li imaš poremećaj ishrane')
  expect(special().textContent).not.toMatch(/trudna|dojiš/)
  await act(async () => special().querySelector('button')!.click())
  expect(special().querySelector('[aria-pressed=true]')).toBeTruthy()
  await tap(i18n.t('onboarding.female'))
  expect(special().textContent).toContain('trudna, dojiš')
  expect(special().querySelector('[aria-pressed=true]')).toBeNull()
})

it('retains the full screening for women, resetting the answer on changing to male', async () => {
  profile.sex = 'female'
  await open()
  expect(special().textContent).toContain('trudna, dojiš')
  await act(async () => special().querySelectorAll('button')[1].click())
  await tap(i18n.t('onboarding.male'))
  expect(special().textContent).not.toMatch(/trudna|dojiš/)
  expect(special().querySelector('[aria-pressed=true]')).toBeNull()
})
