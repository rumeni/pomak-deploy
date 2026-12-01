// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// A tiny fake server for one listed coach.
const server = vi.hoisted(() => ({
  page: null as unknown as Record<string, unknown>,
  posts: [] as { url: string; body: unknown }[],
}))

const coach = vi.hoisted(() => ({
  id: 'coach-1', name: 'Ana Trener', years_experience: 6, specialties: ['strength'], qualifications: '',
  bio: 'Snaga i tehnika.', work_mode: 'in_person', gym_name: 'Teretana Pomak', city: 'Novi Sad', photo: null,
  accepting_clients: true,
}))

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (url === '/coach/directory/coach-1/') return { data: server.page }
      throw new Error(`unexpected GET ${url}`)
    }),
    post: vi.fn(async (url: string, body: unknown) => {
      server.posts.push({ url, body })
      if (url === '/coach/requests/') {
        const request = { id: 'r1', status: 'pending', message: (body as { message: string }).message, created_at: '2026-12-01T10:00:00Z', responded_at: null, coach: { id: 'coach-1', name: 'Ana Trener' }, client: { id: 'me', name: 'Marko' } }
        server.page = { coach, request, blocked: null }
        return { data: request }
      }
      if (url === '/coach/requests/r1/cancel/') {
        server.page = { coach, request: null, blocked: null }
        return { data: {} }
      }
      throw new Error(`unexpected POST ${url}`)
    }),
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('./pictures', () => ({ usePictureUrl: () => ({ url: null, failed: false }), coachPhotoPath: () => null }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'sr' } }),
  initReactI18next: { type: '3rdParty', init: () => {} },
}))

const { CoachPublicPage } = await import('./FindCoach')

let root: Root
let host: HTMLDivElement

async function settle() {
  for (let i = 0; i < 15; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) })
}

async function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  root = createRoot(host)
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/treneri/coach-1']}>
          <Routes><Route path="/treneri/:id" element={<CoachPublicPage />} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await settle()
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.page = { coach, request: null, blocked: null }
  server.posts = []
  host = document.createElement('div')
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('a coach profile from the directory', () => {
  it('sends a request with the message and only the chosen consents, then shows it waiting and can cancel it', async () => {
    await mount()
    expect(host.textContent).toContain('Ana Trener')
    // The public card never shows a street address.
    expect(host.textContent).toContain('coachSpace.directory.addressLater')

    const textarea = host.querySelector('textarea')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!
      setter.call(textarea, 'Želim da ojačam leđa.')
      textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const measurements = host.querySelectorAll<HTMLInputElement>('input[type=checkbox]')[0]
    await act(async () => { measurements.click() })
    await act(async () => { button('coachSpace.directory.send')!.click() })
    await settle()

    expect(server.posts[0]).toEqual({
      url: '/coach/requests/',
      body: { coach_id: 'coach-1', message: 'Želim da ojačam leđa.', share_measurements: true, share_nutrition: false, share_readiness: false, coach_sets_nutrition: false },
    })
    expect(host.textContent).toContain('coachSpace.directory.sentTitle')
    expect(host.querySelector('textarea')).toBeNull()

    await act(async () => { button('coachSpace.directory.cancel')!.click() })
    await settle()
    expect(server.posts[1].url).toBe('/coach/requests/r1/cancel/')
    expect(host.querySelector('textarea')).not.toBeNull()
  })

  it('with a coach already, explains why there is no request form', async () => {
    server.page = { coach, request: null, blocked: 'has_coach' }
    await mount()
    expect(host.textContent).toContain('coachSpace.directory.blocked_has_coach')
    expect(host.querySelector('textarea')).toBeNull()
    expect(button('coachSpace.directory.send')).toBeUndefined()
  })
})
