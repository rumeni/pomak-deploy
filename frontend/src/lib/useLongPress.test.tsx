// @vitest-environment happy-dom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

import { useLongPress } from './useLongPress'

function Page() {
  const [open, setOpen] = useState(false)
  const hold = useLongPress(() => setOpen(true))
  return <><p {...hold}>poruka</p>{open && <div role="presentation" onClick={() => setOpen(false)}>panel</div>}</>
}

afterEach(() => vi.useRealTimers())

it('lifting the finger after a hold does not press what the hold opened; the next tap does', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  await act(async () => root.render(<Page />))
  const panel = () => host.querySelector<HTMLElement>('[role="presentation"]')
  await act(async () => { host.querySelector('p')!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 })) })
  await act(async () => { vi.advanceTimersByTime(600) })
  expect(panel()).not.toBeNull()
  await act(async () => { panel()!.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); panel()!.click() })
  expect(panel()).not.toBeNull()
  await act(async () => { vi.advanceTimersByTime(200) })
  await act(async () => panel()!.click())
  expect(panel()).toBeNull()
  await act(async () => root.unmount())
  host.remove()
})
