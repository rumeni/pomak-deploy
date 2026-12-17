// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./api', () => ({ errorMessage: (e: Error) => `fail: ${e.message}` }))
vi.mock('../i18n', () => ({ default: { t: (key: string) => `t(${key})` } }))
const login = vi.hoisted(() => ({ id: 'login-a' as string | null }))
vi.mock('./tokens', () => ({
  tokens: {
    session: () => ({ id: login.id }),
    isCurrent: (session: { id: string | null }) => !!session.id && session.id === login.id,
  },
}))

const { clearToasts, getToasts, notify } = await import('./toast')
const { createQueryClient } = await import('./queryClient')

const shown = () => getToasts().map((t) => `${t.kind}:${t.message}`)
const run = (meta: Record<string, unknown> | undefined, fn: () => Promise<unknown>) => {
  const client = createQueryClient()
  return client.getMutationCache().build(client, { mutationFn: fn, meta }).execute(undefined).catch(() => {})
}

afterEach(() => { clearToasts(); login.id = 'login-a'; vi.useRealTimers() })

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

  it('a late success from a login that has since ended says nothing', async () => {
    let finish: ((value: number) => void) | null = null
    const client = createQueryClient()
    const pending = client.getMutationCache().build(client, {
      mutationFn: () => new Promise<number>((resolve) => { finish = resolve }), meta: { success: 'toast.goalCreated' },
    }).execute(undefined)
    await vi.waitFor(() => expect(finish).not.toBeNull()) // the request is on its way
    login.id = 'login-b' // logged out and in as someone else meanwhile
    finish!(1)
    await pending
    expect(shown()).toEqual([])
  })

  it('a failure reported after the login changed, while its message waits, says nothing', async () => {
    vi.useFakeTimers()
    await run(undefined, async () => { throw new Error('server says no') })
    login.id = null // logged out before the message appeared
    vi.advanceTimersByTime(100)
    expect(shown()).toEqual([])
  })
})
