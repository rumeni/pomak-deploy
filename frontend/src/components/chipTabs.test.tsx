// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it } from 'vitest'

import { chipColumns } from '../lib/chipColumns'
import { ChipTabs } from './ui'

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

function Tabs({ kind }: { kind?: 'tabs' | 'filters' }) {
  const [value, setValue] = useState<'a' | 'b' | 'c'>('a')
  return <ChipTabs kind={kind} label="Sections" value={value} onChange={setValue}
    items={[{ value: 'a', label: 'First' }, { value: 'b', label: 'Second' }, { value: 'c', label: 'Third' }]} />
}

it('wraps onto new lines instead of scrolling sideways, and marks the chosen tab', async () => {
  await act(async () => root.render(<Tabs />))
  const list = host.querySelector('[role="tablist"]')!
  expect(list.getAttribute('aria-label')).toBe('Sections')
  expect(list.className).toContain('flex-wrap')
  expect(list.className).not.toContain('overflow-x')
  const tabs = [...host.querySelectorAll('[role="tab"]')]
  expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false'])
  await act(async () => (tabs[2] as HTMLButtonElement).click())
  expect(tabs.map((tab) => tab.getAttribute('aria-selected'))).toEqual(['false', 'false', 'true'])
})

it('as filters it is a group of pressed buttons', async () => {
  await act(async () => root.render(<Tabs kind="filters" />))
  expect(host.querySelector('[role="group"]')).not.toBeNull()
  expect(host.querySelector('[role="tab"]')).toBeNull()
  const buttons = [...host.querySelectorAll('button')]
  expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false'])
})

it('fills every row evenly: one row when all fit, else no lone chip on the last line', () => {
  // 6 measurement kinds, labels about 70 px wide
  expect(chipColumns(6, 70, 640)).toBe(6)
  expect(chipColumns(6, 70, 320)).toBe(3)  // 3 + 3
  expect(chipColumns(6, 70, 230)).toBe(3)
  expect(chipColumns(6, 70, 200)).toBe(2)  // 2 + 2 + 2
  // 4 meals that do not fit in one row: 2 + 2, never 3 + 1
  expect(chipColumns(4, 80, 300)).toBe(2)
  expect(chipColumns(4, 80, 360)).toBe(4)
  // 5 sections: 3 + 2
  expect(chipColumns(5, 90, 330)).toBe(3)
  // not measured yet (tests, first paint): all in one row
  expect(chipColumns(3, 0, 0)).toBe(3)
})
