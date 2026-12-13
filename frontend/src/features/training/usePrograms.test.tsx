// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { Routine, RoutinePayload } from './api'
import { firstImportRoutines, type Program } from './programs'

// A fake server with create-only semantics: an ID that exists (also deleted) answers 412.
const server = vi.hoisted(() => ({ routines: [] as Routine[], deletedIds: [] as string[] }))
vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async () => ({ data: server.routines })),
    post: vi.fn(async (_url: string, body: RoutinePayload) => {
      if (server.deletedIds.includes(body.id!) || server.routines.some((r) => r.id === body.id)) throw Object.assign(new Error(), { isAxiosError: true, response: { status: 412 } })
      const routine = { ...body, exercises: [], created_at: '', updated_at: '' } as unknown as Routine
      server.routines.push(routine)
      return { data: routine }
    }),
  },
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1' } }) }))
vi.mock('../../lib/tokens', () => ({ tokens: { session: () => 's1' } }))

import { useAddSuggested } from './usePrograms'

const program = (names: string[]): Program => ({
  key: 'full', sex: 'male', level: 'beginner', days: 3, name: 'P', description: '', recommended: true, routines: names.map((name) => ({ name, exercises: [] })),
})

async function add(p: Program, index: number): Promise<Routine> {
  let run!: ReturnType<typeof useAddSuggested>
  function Probe() {
    const addSuggested = useAddSuggested()
    return <button onClick={() => { run = addSuggested }} />
  }
  const host = document.createElement('div')
  const root = createRoot(host)
  await act(async () => root.render(<QueryClientProvider client={new QueryClient()}><Probe /></QueryClientProvider>))
  document.body.appendChild(host)
  await act(async () => host.querySelector('button')!.click())
  const routine = await run(p, index)
  act(() => root.unmount())
  host.remove()
  return routine
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.assign(server, { routines: [], deletedIds: [] })
})

describe('adding a suggested workout', () => {
  it('finds the copy again after it was renamed or the app language changed', async () => {
    const first = await add(program(['Celo telo A', 'Celo telo B']), 0)
    first.name = 'Moj A'
    expect((await add(program(['Full body A', 'Full body B']), 0)).id).toBe(first.id)
    expect(server.routines).toHaveLength(1)
  })

  it('shares the copy with an import of the whole program', async () => {
    const p = program(['A', 'B'])
    const ids = (await firstImportRoutines(p, 'u1')).map((r) => r.id)
    expect((await add(p, 1)).id).toBe(ids[1])
  })

  it('makes a new copy of one deleted before, and then keeps using that', async () => {
    const p = program(['A'])
    server.deletedIds = [(await firstImportRoutines(p, 'u1'))[0].id!]
    const again = await add(p, 0)
    expect(server.deletedIds).not.toContain(again.id)
    expect((await add(p, 0)).id).toBe(again.id)
    expect(server.routines).toHaveLength(1)
  })
})
