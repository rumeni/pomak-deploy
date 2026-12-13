// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { Routine, RoutinePayload } from './api'
import type { Program } from './programs'

// A tiny fake server: routines are created by POST, a chosen POST fails once.
const server = vi.hoisted(() => ({
  routines: [] as Routine[],
  posts: 0,
  failPost: 0, // which POST (1-based) answers with an error
}))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url === '/training/programs/') return { data: [PROGRAM] }
      if (url === '/training/routines/') return { data: server.routines.map((r) => ({ ...r })) }
      if (url === '/training/program/') return { data: { program: null } }
      if (url === '/training/schedule/') return { data: { days: [] } }
      throw new Error(`unexpected GET ${url}`)
    }),
    post: vi.fn(async (_url: string, body: RoutinePayload) => {
      server.posts += 1
      if (server.posts === server.failPost) throw new Error('network')
      if (server.routines.some((r) => r.id === body.id)) {
        throw Object.assign(new Error('exists'), { isAxiosError: true, response: { status: 412 } })
      }
      server.routines.push({ id: body.id!, name: body.name, notes: body.notes ?? '', program_key: body.program_key, exercises: [], created_at: '', updated_at: '' })
      return { data: {} }
    }),
  },
  errorMessage: () => 'Neuspelo.',
  scopeIsCurrent: () => true,
}))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1' } }) }))
vi.mock('../../lib/tokens', () => ({ tokens: { session: () => 's1' } }))
vi.mock('../../i18n', () => ({ default: { language: 'sr' } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

const PROGRAM: Program = vi.hoisted(() => ({
  key: 'split-3',
  sex: 'male',
  level: 'intermediate',
  days: 3,
  name: 'A · B · C',
  description: 'Three days.',
  recommended: true,
  routines: [
    { name: 'A', exercises: [] },
    { name: 'B', exercises: [] },
    { name: 'C', exercises: [] },
  ],
}))

const { ProgramsSection } = await import('./ProgramsSection')
const { api } = await import('../../lib/api')

/** Like the training screen: routines come from the server and are refetched after an import. */
function Screen() {
  const { data } = useQuery({ queryKey: ['routines'], queryFn: async () => (await api.get<Routine[]>('/training/routines/')).data })
  return <ProgramsSection routines={data} />
}

let root: Root | undefined
let host: HTMLDivElement
let client: QueryClient

const routine = (i: number, extra: Partial<Routine> = {}): Routine => ({
  id: `r${i}`, name: PROGRAM.routines[i].name, notes: PROGRAM.name, program_key: PROGRAM.key,
  exercises: [], created_at: '', updated_at: '', ...extra,
})

/** (Re)mounts the screen against the fake server's current routines. */
async function mount() {
  const previous = root
  if (previous) act(() => previous.unmount())
  root = createRoot(host)
  const current = root
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  await act(async () => {
    current.render(<MemoryRouter><QueryClientProvider client={client}><Screen /></QueryClientProvider></MemoryRouter>)
  })
  await settle()
}

async function settle() {
  for (let i = 0; i < 20; i++) {
    await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
  }
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.routines = []
  server.posts = 0
  server.failPost = 0
  localStorage.clear()
  host = document.createElement('div')
  document.body.appendChild(host)
  await mount()
})

afterEach(() => {
  const current = root
  if (current) act(() => current.unmount())
  root = undefined
  host.remove()
})


describe('a first program import that fails halfway', () => {
  it('keeps the card, its error and retry visible, then resumes without duplicates', async () => {
    server.failPost = 2 // the first routine is created, the second POST fails

    await act(async () => { button('programs.add')!.click() })
    await settle()

    // The refetch now has one routine, but the card still shows its error and retry.
    expect(server.routines).toHaveLength(1)
    expect(host.querySelector('[role=alert]')?.textContent).toBe('Neuspelo.')
    expect(button('programs.retry')).toBeTruthy()
    // Partly imported is not "already in your routines".
    expect(host.textContent).not.toContain('programs.inYourRoutines')

    await act(async () => { button('programs.retry')!.click() })
    await settle()

    expect(server.routines.map((r) => r.name)).toEqual(['A', 'B', 'C'])
    expect(new Set(server.routines.map((r) => r.id)).size).toBe(3)
    expect(host.textContent).toContain('programs.added')
    expect(host.querySelector('[role=alert]')).toBeNull()
  })
})

describe('with routines already there', () => {
  it('a finished program is marked as in your routines', async () => {
    server.routines = [routine(0), routine(1), routine(2)]
    await mount()
    expect(host.textContent).toContain('programs.inYourRoutines')
  })

  it('a first import that stopped halfway on another device is not shown as in your routines', async () => {
    // One of three routines exists and this device has no record of the import.
    server.routines = [routine(0)]
    await mount()
    expect(host.textContent).not.toContain('programs.inYourRoutines')
  })
})
