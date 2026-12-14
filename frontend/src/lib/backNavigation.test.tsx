// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

import { handleBackButton, stepsBackTo, stepsToPreviousPage, useCloseOnBack } from './backNavigation'

describe('the history trail', () => {
  // Training → program → week → (a workout made in the editor came back) the same week again.
  const trail = ['/danas', '/trening', '/trening/program', '/trening/program/nedelja/2', '/trening/program/nedelja/2']
  it('"up" goes to the parent\'s own entry, however many are in between', () => {
    expect(stepsBackTo('/trening/program', trail, 4)).toBe(-2)
    expect(stepsBackTo('/trening', trail, 4)).toBe(-3)
    expect(stepsBackTo('/trening/istorija', trail, 4)).toBeNull()
    expect(stepsBackTo('/trening', trail, null)).toBeNull()
  })
  it('the phone\'s button skips a repeated page', () => {
    expect(stepsToPreviousPage(trail, 4)).toBe(-2)
    expect(stepsToPreviousPage(trail, 2)).toBe(-1)
  })
  it('one plain step where the trail is unknown; nothing left on the first page', () => {
    expect(stepsToPreviousPage(trail, null)).toBe(-1)
    expect(stepsToPreviousPage([], 3)).toBe(-1)
    expect(stepsToPreviousPage(trail, 0)).toBeNull()
  })
})

describe('the phone\'s back button', () => {
  it('closes the open sheet first, the last opened one before the others', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const closed: string[] = []
    const Sheet = ({ name }: { name: string }) => {
      useCloseOnBack(() => closed.push(name))
      return null
    }
    const root = createRoot(document.createElement('div'))
    const back = vi.spyOn(window.history, 'go').mockImplementation(() => undefined)
    const exit = vi.fn()
    await act(async () => root.render(<><Sheet name="first" /><Sheet name="second" /></>))
    handleBackButton(true, exit)
    await act(async () => root.render(<Sheet name="first" />))
    handleBackButton(true, exit)
    expect(closed).toEqual(['second', 'first'])
    expect(back).not.toHaveBeenCalled()
    await act(async () => root.unmount())
    handleBackButton(true, exit)
    expect(back).toHaveBeenCalledWith(-1)
    // After an opened invite link the router's index is NaN: still one plain step.
    window.history.replaceState({ idx: NaN }, '')
    handleBackButton(true, exit)
    expect(back).toHaveBeenLastCalledWith(-1)
    handleBackButton(false, exit)
    expect(exit).toHaveBeenCalledOnce()
  })
})
