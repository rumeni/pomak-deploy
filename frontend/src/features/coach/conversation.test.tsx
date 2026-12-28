// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn(), delete: vi.fn() }))
vi.mock('../../lib/api', () => ({ api: http, errorMessage: () => 'Nema veze' }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: 'sr-Latn' } }) }))

const { CoachMessages } = await import('./CoachMessages')

let root: Root
let host: HTMLDivElement
let messages: Record<string, unknown>[]
const state = { connection_id: 'c1', ended: false, version: null, typing: false, read: null, other_read: null, other_delivered: null, muted: false, pinned: 0, scheduled: 0 }
const message = (id: string, sender: string, extra = {}) => ({
  id, sender_id: sender, text: id, body: id, kind: 'text', created_at: `2026-12-28T10:0${messages.length}:00Z`, updated_at: '', reactions: [], ...extra,
})

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)) })
const button = (label: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`) ?? [...host.querySelectorAll('button')].find((b) => b.textContent === label)
const click = async (label: string) => { await act(async () => button(label)!.click()); await flush() }
async function write(value: string) {
  const field = host.querySelector<HTMLTextAreaElement>('#coach-message')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function open(props = {}) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <CoachMessages selfId="coach" connectionId="c1" screen={{ name: 'Ana', variant: 'inbox', isCoach: true, clientId: 'ana', onBack: vi.fn() }} {...props} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await flush()
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  messages = []
  for (const call of Object.values(http)) call.mockReset()
  http.get.mockImplementation(async (url: string) => ({ data: url === '/coach/chat/state/' ? state : url === '/coach/messages/' ? messages : [] }))
  http.post.mockResolvedValue({ data: {} })
})
afterEach(async () => { await act(async () => root.unmount()); host.remove() })

describe('a conversation', () => {
  it('answers a message, and a failed one is tried again with the same ID', async () => {
    messages = []
    messages.push(message('Pitanje', 'ana'))
    await open()
    await click('chat.messageOptions')
    await click('chat.reply')
    expect(host.textContent).toContain('chat.replyingTo')
    await write('Odgovor')
    const sent: Record<string, unknown>[] = []
    http.post.mockImplementation(async (url: string, body: Record<string, unknown>) => {
      if (url !== '/coach/messages/') return { data: {} }
      sent.push(body)
      if (sent.length === 1) throw new Error('offline')
      return { data: message(String(body.id), 'coach', { text: body.text, body: body.text }) }
    })
    await click('coach.sendMessage')
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('Nema veze')
    expect(host.querySelector<HTMLTextAreaElement>('#coach-message')!.value).toBe('')
    await click('common.retry')
    expect(sent).toHaveLength(2)
    expect(sent[0]).toMatchObject({ text: 'Odgovor', reply_to_id: 'Pitanje', connection_id: 'c1' })
    expect(sent[1]).toEqual(sent[0])
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('edits only the text and leaves the unfinished message as it was', async () => {
    messages.push(message('Moja', 'coach', { created_at: new Date().toISOString() }))
    await open()
    await write('Nacrt')
    await click('chat.messageOptions')
    await click('chat.edit')
    expect(host.querySelector<HTMLTextAreaElement>('#coach-message')!.value).toBe('Moja')
    await write('Ispravljeno')
    http.patch.mockResolvedValue({ data: { ...messages[0], text: 'Ispravljeno', body: 'Ispravljeno', edited_at: 'x' } })
    await click('coach.sendMessage')
    expect(http.patch).toHaveBeenCalledWith('/coach/messages/Moja/', { text: 'Ispravljeno' })
    expect(host.querySelector<HTMLTextAreaElement>('#coach-message')!.value).toBe('Nacrt')
  })

  it("offers editing and deleting only for one's own messages", async () => {
    messages.push(message('Tuđa', 'ana'))
    await open()
    await click('chat.messageOptions')
    expect(button('chat.reply')).toBeTruthy()
    expect(button('chat.edit')).toBeUndefined()
    expect(button('chat.delete')).toBeUndefined()
  })

  it('shows where unread begins, and a deleted message without its options', async () => {
    messages.push(message('Pročitana', 'ana'))
    messages.push(message('Nova', 'ana'))
    messages.push(message('x', 'ana', { kind: 'deleted', body: '', text: 'Ova poruka je obrisana.' }))
    http.get.mockImplementation(async (url: string) => ({ data: url === '/coach/chat/state/' ? { ...state, read: { at: '2026-12-28T10:00:00Z', id: 'Pročitana' } } : url === '/coach/messages/' ? messages : [] }))
    await open()
    expect(host.querySelector('[data-unread]')?.nextElementSibling?.id).toBe('message-Nova')
    expect(host.querySelector('#message-x button')).toBeNull()
    // Read only after that was found.
    expect(http.post).toHaveBeenCalledWith('/coach/messages/read/', { message_id: 'x' })
  })

  it('an archive has nothing to write or change', async () => {
    messages.push(message('Stara', 'ana', { reactions: [{ user_id: 'coach', emoji: '🔥' }] }))
    await open({ readOnly: true })
    expect(host.querySelector('#coach-message')).toBeNull()
    expect(button('chat.messageOptions')).toBeUndefined()
    expect(host.querySelector<HTMLButtonElement>('#message-Stara button')!.disabled).toBe(true)
  })

  it('works with a server that does not know the new fields yet', async () => {
    messages.push({ id: 'a', sender_id: 'ana', text: 'Zdravo', created_at: '2026-12-28T10:00:00Z' })
    http.get.mockImplementation(async (url: string) => {
      if (url === '/coach/chat/state/') throw new Error('404')
      return { data: messages }
    })
    await open()
    expect(host.textContent).toContain('Zdravo')
  })
})
