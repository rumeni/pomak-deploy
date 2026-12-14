// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { CoachInvitation } from './api'

const server = vi.hoisted(() => ({
  invites: new Map<string, Record<string, unknown>>(),
  calls: [] as string[],
  next: 1,
}))

function soon(hours: number) {
  return new Date(Date.now() + hours * 3600_000).toISOString()
}

function make(code: string, extra: Record<string, unknown> = {}) {
  const id = `inv-${server.next++}`
  const invite = { id, code, label: '', created_at: new Date().toISOString(), expires_at: soon(24), status: 'pending', client: null, ...extra }
  server.invites.set(id, invite)
  return invite
}

vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string) => {
      server.calls.push(`GET ${url}`)
      const id = /\/coach\/invitations\/([^/]+)\/$/.exec(url)?.[1]
      if (id && server.invites.has(id)) return { data: { ...server.invites.get(id) } }
      throw new Error(`unexpected GET ${url}`)
    }),
    post: vi.fn(async (url: string, body?: { label?: string }) => {
      server.calls.push(`POST ${url}`)
      if (url === '/coach/invitations/') return { data: make('NEWC0DE1', { label: body?.label ?? '' }) }
      const renew = /\/coach\/invitations\/([^/]+)\/renew\/$/.exec(url)?.[1]
      if (renew) {
        server.invites.get(renew)!.status = 'revoked'
        return { data: make('RENEWED2') }
      }
      throw new Error(`unexpected POST ${url}`)
    }),
    patch: vi.fn(async (url: string, body: { label: string }) => {
      server.calls.push(`PATCH ${url} ${body.label}`)
      const id = /\/coach\/invitations\/([^/]+)\/$/.exec(url)![1]
      Object.assign(server.invites.get(id)!, { label: body.label })
      return { data: server.invites.get(id) }
    }),
    delete: vi.fn(async (url: string) => {
      server.calls.push(`DELETE ${url}`)
      const id = /\/coach\/invitations\/([^/]+)\/$/.exec(url)![1]
      server.invites.get(id)!.status = 'revoked'
      return { data: null }
    }),
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }))
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: Record<string, unknown>) => [key, ...Object.values(o ?? {})].join(':'),
  }),
}))

// The sheet loads the QR library on demand; on a busy machine that alone can outlast the first test.
await import('@zxing/library')
const { InviteSheet } = await import('./InviteSheet')

let root: Root
let host: HTMLDivElement
const copied: string[] = []
const onClose = vi.fn()

function Where() {
  const location = useLocation()
  return <p data-testid="where">{location.pathname}</p>
}

async function settle(rounds = 15) {
  for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 10)) })
}

async function open(invitations: CoachInvitation[], initialId?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={['/trener/klijenti']}>
          <Routes><Route path="*" element={<><Where /><InviteSheet invitations={invitations} initialId={initialId} onClose={onClose} /></>} /></Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await settle()
}

const text = () => host.textContent ?? ''
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.includes(label))!

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  server.invites.clear()
  server.calls = []
  copied.length = 0
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (value: string) => { copied.push(value) } } })
  Object.defineProperty(navigator, 'share', { configurable: true, value: undefined })
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('Add a client', () => {
  it('opens straight on a new invitation: QR code, code and time left', async () => {
    await open([])
    expect(server.calls.filter((c) => c.startsWith('POST'))).toEqual(['POST /coach/invitations/'])
    expect(text()).toContain('NEWC-0DE1')
    expect(host.querySelector('svg[role="img"] path')?.getAttribute('d')).toBeTruthy()
    expect(text()).toMatch(/coachSpace\.invite\.validHours:2[34]/)
    expect(text()).toContain('coachSpace.invite.waiting')
  })

  it('shows the newest waiting invitation instead of making another', async () => {
    const old = make('OLDC0DE1', { created_at: '2026-12-09T08:00:00Z' })
    const recent = make('RECENT12', { created_at: '2026-12-09T09:00:00Z' })
    await open([old, recent] as unknown as CoachInvitation[])
    expect(server.calls.some((c) => c.startsWith('POST'))).toBe(false)
    expect(text()).toContain('RECE-NT12')
    // The other one is one tap away.
    expect(text()).toContain('coachSpace.invite.others:1')
  })

  it('confirms who accepted and leads to the client', async () => {
    const invite = make('ABCD2345', { status: 'used', client: { id: 'ana', name: 'Ana' } })
    await open([invite] as unknown as CoachInvitation[], invite.id)
    expect(text()).toContain('coachSpace.invite.acceptedTitle:Ana')
    await act(async () => button('coachSpace.invite.openClient').click())
    expect(onClose).toHaveBeenCalled()
    expect(host.querySelector('[data-testid="where"]')?.textContent).toBe('/trener/klijenti/ana')
  })

  it('watches a waiting invitation until the client accepts', async () => {
    const invite = make('ABCD2345')
    await open([invite] as unknown as CoachInvitation[], invite.id)
    expect(text()).toContain('ABCD-2345')
    Object.assign(invite, { status: 'used', client: { id: 'ana', name: 'Ana' } })
    await act(async () => { await new Promise((r) => setTimeout(r, 3200)) })
    await settle()
    expect(text()).toContain('coachSpace.invite.acceptedTitle:Ana')
  }, 10_000)

  it('an expired invitation gets a new code in one tap', async () => {
    const invite = make('ABCD2345', { expires_at: soon(-1) })
    await open([invite] as unknown as CoachInvitation[], invite.id)
    expect(text()).toContain('coachSpace.invite.expiredTitle')
    await act(async () => button('coachSpace.invite.newCode').click())
    await settle()
    expect(server.calls).toContain(`POST /coach/invitations/${invite.id}/renew/`)
    expect(text()).toContain('RENE-WED2')
  })

  it('without a share sheet the link is copied; the code is copied as shown', async () => {
    const invite = make('ABCD2345')
    await open([invite] as unknown as CoachInvitation[], invite.id)
    await act(async () => button('coachSpace.invite.share').click())
    await settle(3)
    expect(copied).toEqual([`${window.location.origin}/povezi/ABCD2345`])
    await act(async () => button('ABCD-2345').click())
    await settle(3)
    expect(copied[1]).toBe('ABCD-2345')
    expect(text()).toContain('✓ coachSpace.invite.copied')
  })

  it('uses the phone’s share sheet where there is one', async () => {
    const shared: ShareData[] = []
    Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: ShareData) => { shared.push(data) } })
    const invite = make('ABCD2345')
    await open([invite] as unknown as CoachInvitation[], invite.id)
    await act(async () => button('coachSpace.invite.share').click())
    await settle(3)
    expect(shared).toHaveLength(1)
    expect(shared[0].url).toBe(`${window.location.origin}/povezi/ABCD2345`)
    expect(shared[0].text).toContain('ABCD-2345')
    expect(copied).toEqual([])
  })

  it('cancelling stops the code', async () => {
    const invite = make('ABCD2345')
    await open([invite] as unknown as CoachInvitation[], invite.id)
    await act(async () => button('coachSpace.invite.revoke').click())
    await settle()
    expect(server.calls).toContain(`DELETE /coach/invitations/${invite.id}/`)
    expect(text()).toContain('coachSpace.invite.revokedTitle')
  })

  it('"for whom" is saved when leaving the field', async () => {
    const invite = make('ABCD2345')
    await open([invite] as unknown as CoachInvitation[], invite.id)
    const input = host.querySelector<HTMLInputElement>('input')!
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(input, 'Ana iz teretane')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => { input.focus(); input.blur() })
    await settle()
    expect(server.calls).toContain(`PATCH /coach/invitations/${invite.id}/ Ana iz teretane`)
  })
})
