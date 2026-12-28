import { keepPreviousData, useMutation, useQuery, useQueryClient, type InfiniteData, type QueryClient } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { api } from '../../../lib/api'
import { chatKey, chatParams, type ChatTarget, type CoachMessage } from '../api'
import type { CardOption, CardType, Cursor } from './model'

const CONVERSATIONS = ['coach-conversations']
const UNREAD = ['coach-unread']

export interface ChatState {
  connection_id: string
  ended: boolean
  /** Changes with any change of any message. */
  version: string | null
  typing: boolean
  read: Cursor | null
  other_read: Cursor | null
  other_delivered: Cursor | null
  muted: boolean
  pinned: number
  scheduled: number
}

/** How often an open conversation asks: quickly while something is happening, slower when it is quiet. */
const BUSY_MS = 4_000
const QUIET_MS = 12_000
const BUSY_FOR_MS = 120_000

/**
 * What the other side is doing now, and whether any message changed: only then are the messages
 * loaded again. Nothing is asked while the app is in the background.
 */
export function useChatState(target: ChatTarget, { enabled, live }: { enabled: boolean; live: boolean }) {
  const qc = useQueryClient()
  const key = chatKey(target)
  const lastNews = useRef(0)
  const handled = useRef<string | null>(null)
  const state = useQuery({
    queryKey: ['coach-chat-state', key],
    queryFn: async () => (await api.get<ChatState>('/coach/chat/state/', { params: chatParams(target) })).data,
    enabled,
    staleTime: 0,
    refetchInterval: live ? () => (Date.now() - lastNews.current < BUSY_FOR_MS ? BUSY_MS : QUIET_MS) : false,
    refetchOnWindowFocus: 'always',
    retry: false,
  })
  const { version, typing } = state.data ?? {}
  useEffect(() => { lastNews.current = Date.now() }, [version, typing, key])
  useEffect(() => {
    if (!version || handled.current === `${key}:${version}`) return
    handled.current = `${key}:${version}`
    const loaded = qc.getQueryData<InfiniteData<CoachMessage[]>>(['coach-messages', key])?.pages.flat()
    // Still loading: it is loading what is newest now. Already has this change (it was made here): nothing to do.
    if (!loaded || loaded.some((m) => m.updated_at === version)) return
    void qc.invalidateQueries({ queryKey: ['coach-messages'] })
    void qc.invalidateQueries({ queryKey: ['coach-pinned', key] })
    void qc.invalidateQueries({ queryKey: CONVERSATIONS })
  }, [version, key, qc])
  /** Something was done here: ask quickly for a while. */
  const wake = () => { lastNews.current = Date.now() }
  return { ...state, wake }
}

/** Tells the other side about typing, at most every 3 s; `stop` when the message went out or was cleared. */
export function useTyping(target: ChatTarget) {
  const last = useRef(0)
  const post = (typing: boolean) => void api.post('/coach/chat/typing/', { ...chatParams(target), typing }).catch(() => undefined)
  return {
    typing: () => {
      if (Date.now() - last.current < 3000) return
      last.current = Date.now()
      post(true)
    },
    stop: () => {
      if (!last.current) return
      last.current = 0
      post(false)
    },
  }
}

/** Put a changed message where it is shown, without loading the conversation again. */
export function replaceMessage(qc: QueryClient, message: CoachMessage) {
  qc.setQueriesData<InfiniteData<CoachMessage[]>>({ queryKey: ['coach-messages'] }, (old) => old && ({
    ...old, pages: old.pages.map((page) => page.map((m) => (m.id === message.id ? message : m))),
  }))
}

type MessageAction =
  | { id: string; do: 'edit'; text: string }
  | { id: string; do: 'delete' }
  | { id: string; do: 'react'; emoji: string | null }
  | { id: string; do: 'pin'; pinned: boolean }

/** Edit, delete, react to or pin one message. */
export function useMessageAction() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (action: MessageAction) => {
      const url = `/coach/messages/${action.id}/`
      const request = action.do === 'edit' ? api.patch<CoachMessage>(url, { text: action.text })
        : action.do === 'delete' ? api.delete<CoachMessage>(url)
          : action.do === 'react' ? api.put<CoachMessage>(`${url}reaction/`, { emoji: action.emoji })
            : api.put<CoachMessage>(`${url}pin/`, { pinned: action.pinned })
      return (await request).data
    },
    onSuccess: (message, action) => {
      replaceMessage(qc, message)
      return Promise.all([
        ...(action.do === 'react' ? [] : [qc.invalidateQueries({ queryKey: ['coach-pinned'] }), qc.invalidateQueries({ queryKey: ['coach-chat-state'] })]),
        // Quotes of it, and the last message in the list, show the change too.
        ...(action.do === 'edit' || action.do === 'delete'
          ? [qc.invalidateQueries({ queryKey: ['coach-messages'] }), qc.invalidateQueries({ queryKey: CONVERSATIONS })] : []),
      ])
    },
  })
}

export function usePinned(target: ChatTarget, enabled: boolean) {
  return useQuery({
    queryKey: ['coach-pinned', chatKey(target)],
    queryFn: async () => (await api.get<CoachMessage[]>('/coach/messages/pinned/', { params: chatParams(target) })).data,
    enabled,
  })
}

export function useMessageSearch(target: ChatTarget, query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: ['coach-message-search', chatKey(target), q],
    queryFn: async () => (await api.get<CoachMessage[]>('/coach/messages/search/', { params: { ...chatParams(target), q } })).data,
    enabled: q.length > 1,
    staleTime: 5_000,
    placeholderData: keepPreviousData,
  })
}

export type SharedKind = 'images' | 'videos' | 'documents'

export async function loadShared(target: ChatTarget, kind: SharedKind, before: string | null) {
  return (await api.get<{ results: CoachMessage[]; more: boolean }>('/coach/messages/shared/', {
    params: { ...chatParams(target), kind, ...(before ? { before } : {}) },
  })).data
}

export function useCardOptions(target: ChatTarget, type: CardType, query: string) {
  const q = query.trim()
  return useQuery({
    queryKey: ['coach-card-options', chatKey(target), type, q],
    queryFn: async () => (await api.get<CardOption[]>('/coach/chat/cards/', { params: { ...chatParams(target), type, q } })).data,
    staleTime: 0,
    placeholderData: keepPreviousData,
  })
}

/** Upload a voice message, a video or a document for the next message. */
export async function uploadFile(target: ChatTarget, file: {
  blob: Blob; kind: 'voice' | 'video' | 'document'; name: string; durationMs?: number; waveform?: number[]; poster?: Blob | null
}): Promise<{ id: string }> {
  const form = new FormData()
  form.append('file', file.blob, file.name)
  form.append('kind', file.kind)
  form.append('name', file.name)
  for (const [name, value] of Object.entries(chatParams(target))) form.append(name, value)
  if (file.durationMs !== undefined) form.append('duration_ms', String(Math.round(file.durationMs)))
  if (file.waveform?.length) form.append('waveform', JSON.stringify(file.waveform))
  if (file.poster) form.append('poster', file.poster, 'poster.jpg')
  // Up to 4 MB: a phone on a slow network needs longer than an ordinary request.
  return (await api.post<{ id: string }>('/coach/files/', form, { timeout: 90_000 })).data
}

/** One side's settings of a conversation: muted, or (coach) put back as unread. */
export function useChatSettings() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ target, ...body }: { target: ChatTarget; muted?: boolean; unread?: boolean }) =>
      (await api.patch<{ muted: boolean; unread: boolean }>('/coach/chat/settings/', { ...chatParams(target), ...body })).data,
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ['coach-chat-state'] }),
      qc.invalidateQueries({ queryKey: CONVERSATIONS }),
      qc.invalidateQueries({ queryKey: UNREAD }),
    ]),
  })
}

// ---- the coach's writing tools ---------------------------------------------------------------

export interface QuickReply { id: string; title: string; text: string }
const QUICK = ['coach-quick-replies']

export function useQuickReplies() {
  return useQuery({ queryKey: QUICK, queryFn: async () => (await api.get<QuickReply[]>('/coach/quick-replies/')).data })
}

export function useSaveQuickReply() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async ({ id, ...body }: { id?: string; title: string; text: string }) =>
      (await (id ? api.patch<QuickReply>(`/coach/quick-replies/${id}/`, body) : api.post<QuickReply>('/coach/quick-replies/', body))).data,
    onSuccess: () => qc.invalidateQueries({ queryKey: QUICK }),
  })
}

export function useDeleteQuickReply() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (id: string) => api.delete(`/coach/quick-replies/${id}/`),
    onSuccess: () => qc.invalidateQueries({ queryKey: QUICK }),
  })
}

export interface ScheduledMessage { id: string; text: string; send_at: string }

export function useScheduled(target: ChatTarget) {
  return useQuery({
    queryKey: ['coach-scheduled', chatKey(target)],
    queryFn: async () => (await api.get<ScheduledMessage[]>('/coach/scheduled/', { params: chatParams(target) })).data,
    staleTime: 0,
  })
}

export function useScheduleAction(target: ChatTarget) {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (action: ({ do: 'create' | 'update' } & ScheduledMessage) | { do: 'cancel'; id: string }) => {
      if (action.do === 'cancel') return void await api.delete(`/coach/scheduled/${action.id}/`)
      const body = { text: action.text, send_at: action.send_at }
      if (action.do === 'update') return void await api.patch(`/coach/scheduled/${action.id}/`, body)
      await api.post('/coach/scheduled/', { id: action.id, ...body, ...chatParams(target) })
    },
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: ['coach-scheduled'] }),
      qc.invalidateQueries({ queryKey: ['coach-chat-state'] }),
    ]),
  })
}

export function useBulkMessage() {
  const qc = useQueryClient()
  return useMutation({
    networkMode: 'always',
    mutationFn: async (body: { id: string; text: string; client_ids: string[] }) =>
      (await api.post<{ sent: number }>('/coach/messages/bulk/', body, { timeout: 60_000 })).data,
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ['coach-messages'] }),
      qc.invalidateQueries({ queryKey: CONVERSATIONS }),
    ]),
  })
}
