// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api', () => ({ errorMessage: (e: Error) => `fail: ${e.message}` }))
vi.mock('../i18n', () => ({ default: { t: (key: string) => `t(${key})` } }))

const { clearToasts, getToasts, notify } = await import('./toast')
const { createQueryClient } = await import('./queryClient')

const shown = () => getToasts().map((t) => `${t.kind}:${t.message}`)
const run = (meta: Record<string, unknown> | undefined, fn: () => Promise<unknown>) => {
  const client = createQueryClient()
  return client.getMutationCache().build(client, { mutationFn: fn, meta }).execute(undefined).catch(() => {})
}

afterEach(() => clearToasts())

describe('app-wide messages', () => {
  it('shows the same message once and keeps only the latest three', () => {
    notify('success', 'A'); notify('success', 'A'); notify('error', 'B'); notify('info', 'C'); notify('success', 'D')
    expect(shown()).toEqual(['error:B', 'info:C', 'success:D'])
  })

  it('an action says it is done only when it names a message', async () => {
    const client = createQueryClient()
    await client.getMutationCache().build(client, { mutationFn: async () => 1, meta: { success: 'toast.goalCreated' } }).execute(undefined)
    await client.getMutationCache().build(client, { mutationFn: async () => 2 }).execute(undefined)
    expect(shown()).toEqual(['success:t(toast.goalCreated)'])
  })

  it('every failure says what went wrong, except background work', async () => {
    vi.useFakeTimers()
    await run(undefined, async () => { throw new Error('offline') })
    await run({ silent: true }, async () => { throw new Error('read receipt') })
    vi.advanceTimersByTime(100)
    vi.useRealTimers()
    expect(shown()).toEqual(['error:fail: offline'])
  })

  it('no second copy when the form already shows the same error on screen', async () => {
    const { shownInView } = await import('./queryClient')
    const inline = document.createElement('p')
    inline.setAttribute('role', 'alert')
    inline.textContent = 'fail: bad'
    document.body.appendChild(inline)
    inline.getBoundingClientRect = () => ({ top: 10, bottom: 40, height: 30 }) as DOMRect
    expect(shownInView('fail: bad')).toBe(true)
    inline.getBoundingClientRect = () => ({ top: -400, bottom: -370, height: 30 }) as DOMRect
    expect(shownInView('fail: bad')).toBe(false) // scrolled away: the toast is shown
    inline.remove()
  })
})
