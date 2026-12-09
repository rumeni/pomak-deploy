// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const calls = vi.hoisted(() => ({ list: [] as { method: string; url: string; body?: unknown }[] }))
const review = vi.hoisted(() => ({
  id: 'rev-1', rating: 2, text: 'Kasnio je.', author: 'Jelena', created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z',
  reply: '', replied_at: null, reported_at: null, report_reason: '', hidden: false,
}))
vi.mock('../../lib/api', () => ({
  api: {
    get: vi.fn(async (url: string) => { calls.list.push({ method: 'GET', url }); return { data: { average: 2, count: 1, reviews: [review] } } }),
    put: vi.fn(async (url: string, body: unknown) => { calls.list.push({ method: 'PUT', url, body }); return { data: review } }),
    post: vi.fn(async (url: string, body: unknown) => { calls.list.push({ method: 'POST', url, body }); return { data: review } }),
    delete: vi.fn(async (url: string) => { calls.list.push({ method: 'DELETE', url }); return { data: review } }),
  },
  errorMessage: () => 'Neuspelo.',
}))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const { ReceivedReviews } = await import('./CoachReviews')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let root: Root
let host: HTMLDivElement
const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
async function type(label: string, value: string) {
  const area = host.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"]`)!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(area, value)
    area.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function settle() { for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 5)) }) }

beforeEach(async () => {
  calls.list = []
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(<QueryClientProvider client={new QueryClient()}><ReceivedReviews /></QueryClientProvider>) })
  await settle()
})
afterEach(() => { act(() => root.unmount()); host.remove() })

describe("the coach's own reviews", () => {
  it('shows the review but offers no way to edit or delete it', () => {
    expect(host.textContent).toContain('Kasnio je.')
    expect(button('coachSpace.reviews.edit')).toBeUndefined()
    expect(button('coachSpace.reviews.delete')).toBeUndefined()
  })

  it('answers publicly', async () => {
    await act(async () => { button('coachSpace.reviews.reply')!.click() })
    await type('coachSpace.reviews.reply', '  Izvini, popravio sam termine.  ')
    await act(async () => { button('coachSpace.reviews.publishReply')!.click() })
    await settle()
    expect(calls.list).toContainEqual({ method: 'PUT', url: '/coach/reviews/rev-1/reply/', body: { reply: 'Izvini, popravio sam termine.' } })
  })

  it('reports it with a reason', async () => {
    await act(async () => { button('coachSpace.reviews.report')!.click() })
    expect(button('coachSpace.reviews.sendReport')!.disabled).toBe(true)
    await type('coachSpace.reviews.reportReason', 'Netačno.')
    await act(async () => { button('coachSpace.reviews.sendReport')!.click() })
    await settle()
    expect(calls.list).toContainEqual({ method: 'POST', url: '/coach/reviews/rev-1/report/', body: { reason: 'Netačno.' } })
  })
})
