// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The 3D view's code cannot be loaded (e.g. an old app asking for a removed chunk).
vi.mock('./Body3D', () => { throw new Error('chunk missing') })

const { BodyFigures } = await import('./BodyFigures')

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // Pretend the phone has WebGL, so the 3D view is attempted.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

describe('the body figures', () => {
  it('a failed 3D import falls back to the flat outline', async () => {
    root = createRoot(host)
    await act(async () => {
      root.render(<BodyFigures figures={[{ body: { sex: 'male', heightCm: 180, weightKg: 80 }, tone: 'now' }]} captions={['now']} />)
    })
    for (let i = 0; i < 5; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
    expect(host.querySelector('svg[viewBox="0 0 100 220"]')).not.toBeNull()
    expect(host.textContent).toContain('now')
  })
})
