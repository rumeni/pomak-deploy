import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, Card, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useCloseOnBack } from '../../lib/backNavigation'
import { getFormatLocale } from '../../lib/format'
import { useMediaQuery } from '../../lib/useMediaQuery'
import { useVisualViewport } from '../../lib/useVisualViewport'
import { uuid } from '../../lib/uuid'
import { useCoachMessages, useSendCoachMessage, type CoachMessage, type NewMessage } from './api'
import { Avatar } from './Avatar'
import { useChatSettings, useChatState, useMessageAction, usePinned, useTyping, uploadFile } from './chat/api'
import { AttachSheet } from './chat/AttachSheet'
import { CardPicker } from './chat/CardPicker'
import { CardView } from './chat/CardView'
import { QuickRepliesSheet, ScheduleSheet } from './chat/CoachTools'
import { Composer } from './chat/Composer'
import { PinnedSheet, SearchSheet, SharedSheet } from './chat/FindSheets'
import { Icon } from './chat/icons'
import { MenuRow, MessageActions } from './chat/MessageActions'
import { Bubble, MessageBubble, Quote, type ChatSide } from './chat/MessageBubble'
import { dayKey, dayLabel, deliveryStatus, firstUnreadId, messageBody, messageKind, type CardOption, type CardType } from './chat/model'
import type { Recording } from './chat/recorder'
import { MAX_FILE_BYTES, prepareVideo, VideoError } from './chat/video'
import { usePreview } from './chat/words'
import { useMarkRead } from './inboxApi'
import { PictureError, shrinkPicture, useUploadPicture } from './pictures'
import { mergeCoachMessagePages } from './messages'
import { chatScrollTop, nearChatBottom } from './chatScroll'

/** What is attached to the message being written. */
type Attachment =
  | { type: 'image'; id: string; preview: string }
  | { type: 'file'; kind: 'voice' | 'video' | 'document'; id: string; name: string }
  | { type: 'card'; option: CardOption }

/** A message on its way, or one that did not get through (the same ID is tried again). */
interface Outgoing { message: NewMessage; attachment: Attachment | null; error: string | null }

type Sheet = 'attach' | 'search' | 'pinned' | 'shared' | 'quick' | 'schedule' | 'menu' | { picker: CardType } | { message: string }

/** The conversation as a screen of its own: on a phone the whole screen, on a computer a panel. */
export interface ChatScreen {
  name: string
  photo?: string | null
  onBack: () => void
  /** `inbox` fills the height beside the list; `tab` sits under the coach's card. */
  variant: 'inbox' | 'tab'
  isCoach: boolean
  clientId: string
  /** The coach put the conversation back as unread: leave it. */
  onMarkedUnread?: () => void
}

/** Unfinished messages, kept while the app is open: leaving a conversation does not lose one. */
const drafts = new Map<string, string>()

/**
 * One conversation. `connectionId` addresses any of the user's conversations (an ended one is a
 * read-only archive: no polling, no input); otherwise the active one with `clientId` (coach) or
 * the client's own. With `screen` it has a header with everything a conversation offers; without
 * it, it is a card on another page (the comments on a workout or a week, an archive).
 */
export function CoachMessages({ selfId, clientId, connectionId, workoutId, weekStart, readOnly = false, title, workoutLink, weekLink, screen }: {
  selfId: string
  clientId?: string
  connectionId?: string
  /** Only the comments on this workout; new messages are comments on it. */
  workoutId?: string
  /** Only the comments on this week (its Monday); new messages are comments on it. */
  weekStart?: string
  readOnly?: boolean
  title?: string
  /** Where a comment's workout opens (the coach's review or the client's history); none: no link. */
  workoutLink?: (workoutId: string) => string
  /** Where a comment's week opens; none: no link. */
  weekLink?: (weekStart: string) => string
  screen?: ChatScreen
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const preview = usePreview()
  const target = { clientId, connectionId, workoutId, weekStart }
  const fullConversation = !workoutId && !weekStart
  const live = !readOnly
  const messages = useCoachMessages(target, { live, watched: fullConversation })
  const state = useChatState(target, { enabled: fullConversation, live })
  const send = useSendCoachMessage(target)
  const action = useMessageAction()
  const settings = useChatSettings()
  const typing = useTyping(target)
  const upload = useUploadPicture(connectionId ? { connection_id: connectionId } : clientId ? { client_id: clientId } : {})
  const conversationKey = `${selfId}:${connectionId ?? clientId ?? 'own'}:${workoutId ?? ''}:${weekStart ?? ''}`

  const [text, setText] = useState(() => drafts.get(conversationKey) ?? '')
  const [attachment, setAttachment] = useState<Attachment | null>(null)
  const [replyTo, setReplyTo] = useState<CoachMessage | null>(null)
  const [editing, setEditing] = useState<CoachMessage | null>(null)
  const [outgoing, setOutgoing] = useState<Outgoing[]>([])
  /** Something being prepared or uploaded for this message: its share done, or null when unknown. */
  const [working, setWorking] = useState<{ label: string; done: number | null } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [highlighted, setHighlighted] = useState<string | null>(null)
  const [atBottom, setAtBottom] = useState(true)
  const videoWork = useRef<AbortController | null>(null)

  const items = mergeCoachMessagePages(messages.data?.pages ?? [])
  const newestId = items.at(-1)?.id ?? null
  const listRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const restoreScroll = useRef<{ top: number; height: number } | null>(null)
  const previousCount = useRef(0)
  const previousNewestId = useRef<string | null>(null)
  const readerNearBottom = useRef(true)
  /** The list's sizes when last measured: a scroll that comes with new ones is not the reader's. */
  const measured = useRef({ box: 0, content: 0 })
  const lastConversation = useRef(conversationKey)

  // Where the unread messages began when the conversation was opened: found once, before opening it
  // marks them read. `undefined`: not known yet.
  const [unreadFrom, setUnreadFrom] = useState<{ key: string; id: string | null }>()
  const opened = unreadFrom?.key === conversationKey
  if (!opened && messages.data && (!fullConversation || state.data || state.isError)) {
    setUnreadFrom({ key: conversationKey, id: fullConversation && state.data ? firstUnreadId(items, selfId, state.data.read) : null })
  }
  const unreadId = opened ? unreadFrom.id : null

  // Initial load shows the newest message, or where the unread ones begin. Polling follows new
  // messages only when the reader was already near the bottom. Loading older pages preserves the
  // reader's original position, even across a refetch.
  useLayoutEffect(() => {
    if (lastConversation.current !== conversationKey) {
      lastConversation.current = conversationKey
      // A lost-response retry belongs to its original workout/week, never to a new conversation.
      setOutgoing([])
      setText(drafts.get(conversationKey) ?? '')
      setAttachment(null)
      setReplyTo(null)
      setEditing(null)
      setProblem(null)
      setSheet(null)
      videoWork.current?.abort()
      previousCount.current = 0
      previousNewestId.current = null
      readerNearBottom.current = true
      restoreScroll.current = null
    }
    const box = listRef.current
    if (!box || !opened) return
    const marker = previousCount.current === 0 && unreadId ? box.querySelector<HTMLElement>('[data-unread]') : null
    if (marker) {
      box.scrollTop = Math.max(0, marker.offsetTop - 12)
      readerNearBottom.current = nearChatBottom(box.scrollTop, box.clientHeight, box.scrollHeight)
    } else {
      const top = chatScrollTop({
        previousCount: previousCount.current,
        count: items.length,
        previousNewestId: previousNewestId.current,
        newestId,
        nearBottom: readerNearBottom.current,
        scrollHeight: box.scrollHeight,
        restore: restoreScroll.current,
      })
      if (top !== null) box.scrollTop = top
    }
    previousCount.current = items.length
    previousNewestId.current = newestId
    restoreScroll.current = null
  }, [items.length, messages.data, conversationKey, newestId, opened, unreadId])

  // The keyboard opening, a picture arriving or the field growing changes the heights: who was
  // reading the newest message keeps seeing it, right above the field.
  useEffect(() => {
    const box = listRef.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      if (readerNearBottom.current) box.scrollTop = box.scrollHeight
      measured.current = { box: box.clientHeight, content: box.scrollHeight }
    })
    observer.observe(box)
    if (contentRef.current) observer.observe(contentRef.current)
    return () => observer.disconnect()
  }, [])

  // The whole conversation is on screen (not only a workout's or a week's comments): what the
  // other side wrote up to the newest message is read, once the app is actually visible.
  const markRead = useMarkRead()
  // Confirmed by the server, and in flight: a failed request is tried again with the next
  // refresh of the conversation (at most once per refresh), never lost until a new message.
  const readDone = useRef<string | null>(null)
  const readInFlight = useRef<string | null>(null)
  // A coach's own messages too: opening the conversation also ends "put back as unread".
  const newestFromOther = items.length > 0 && (!!screen?.isCoach || items.some((m) => m.sender_id !== selfId))
  const refreshedAt = messages.dataUpdatedAt
  useEffect(() => {
    readDone.current = null
    readInFlight.current = null
  }, [conversationKey])
  useEffect(() => {
    if (!fullConversation || !opened || !newestId || !newestFromOther) return
    const mark = () => {
      if (document.visibilityState !== 'visible' || readDone.current === newestId || readInFlight.current === newestId) return
      const target = newestId
      const forConversation = conversationKey
      readInFlight.current = target
      markRead.mutate(target, {
        onSuccess: () => { if (lastConversation.current === forConversation) readDone.current = target },
        onSettled: () => { if (readInFlight.current === target) readInFlight.current = null },
      })
    }
    mark()
    document.addEventListener('visibilitychange', mark)
    window.addEventListener('online', mark)
    return () => {
      document.removeEventListener('visibilitychange', mark)
      window.removeEventListener('online', mark)
    }
    // markRead is a stable mutation object; the newest message and each refresh matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newestId, fullConversation, newestFromOther, refreshedAt, conversationKey, opened])

  const loadOlder = () => {
    const box = listRef.current
    if (box) restoreScroll.current = { top: box.scrollTop, height: box.scrollHeight }
    return messages.fetchNextPage()
  }
  const toBottom = () => {
    const box = listRef.current
    if (box) box.scrollTop = box.scrollHeight
  }

  /** Shows a message found by search, pinned or quoted, loading older ones until it is there. */
  const showMessage = async (id: string) => {
    setSheet(null)
    const forConversation = conversationKey
    let loaded = messages.data?.pages ?? []
    for (let more = messages.hasNextPage; more && !loaded.some((page) => page.some((m) => m.id === id));) {
      const next = await messages.fetchNextPage()
      if (lastConversation.current !== forConversation || next.isError) return
      loaded = next.data?.pages ?? []
      more = next.hasNextPage
    }
    // The page just loaded is drawn a moment later.
    let found = document.getElementById(`message-${id}`)
    for (let tries = 0; !found && tries < 20; tries++) {
      await new Promise((resolve) => setTimeout(resolve, 50))
      found = document.getElementById(`message-${id}`)
    }
    if (!found || lastConversation.current !== forConversation) return
    readerNearBottom.current = false
    found.scrollIntoView({ block: 'center', behavior: 'instant' })
    setHighlighted(id)
  }
  useEffect(() => {
    if (!highlighted) return
    const timer = window.setTimeout(() => setHighlighted(null), 1800)
    return () => window.clearTimeout(timer)
  }, [highlighted])

  // ---- writing ----------------------------------------------------------------------------

  const changeText = (value: string) => {
    setText(value)
    if (editing) return
    if (value) drafts.set(conversationKey, value)
    else drafts.delete(conversationKey)
    if (!fullConversation) return
    if (value.trim()) {
      state.wake()
      typing.typing()
    } else typing.stop()
  }

  // The preview's object URL is released when the draft or the message being sent goes away.
  const release = useCallback((dropped: Attachment | null) => {
    if (dropped?.type === 'image') URL.revokeObjectURL(dropped.preview)
  }, [])
  const attached = useRef<Attachment | null>(null)
  useEffect(() => { attached.current = attachment }, [attachment])
  useEffect(() => () => {
    release(attached.current)
    videoWork.current?.abort()
  }, [release])
  const attach = (next: Attachment | null) => {
    release(attachment)
    setAttachment(next)
  }

  const deliver = async (item: Outgoing) => {
    const forConversation = conversationKey
    const mine = (o: Outgoing) => o.message.id === item.message.id
    setOutgoing((old) => (old.some(mine) ? old.map((o) => (mine(o) ? { ...o, error: null } : o)) : [...old, item]))
    readerNearBottom.current = true
    // Answered: "unread" no longer says anything.
    setUnreadFrom({ key: forConversation, id: null })
    state.wake()
    try {
      await send.mutateAsync(item.message)
      release(item.attachment)
      if (lastConversation.current === forConversation) setOutgoing((old) => old.filter((o) => !mine(o)))
    } catch (e) {
      if (lastConversation.current === forConversation) setOutgoing((old) => old.map((o) => (mine(o) ? { ...o, error: errorMessage(e) } : o)))
    }
  }

  const submit = () => {
    const words = text.trim()
    setProblem(null)
    if (editing) {
      if (!words) return
      action.mutate({ id: editing.id, do: 'edit', text: words }, { onSuccess: stopEditing, onError: (e) => setProblem(errorMessage(e)) })
      return
    }
    if (!words && !attachment) return
    void deliver({
      message: {
        id: uuid(), text: words,
        image_id: attachment?.type === 'image' ? attachment.id : null,
        file_id: attachment?.type === 'file' ? attachment.id : null,
        card: attachment?.type === 'card' ? { type: attachment.option.type, id: attachment.option.id } : null,
        reply_to_id: replyTo?.id ?? null,
      },
      attachment, error: null,
    })
    drafts.delete(conversationKey)
    setText('')
    setAttachment(null)
    setReplyTo(null)
    typing.stop()
  }
  const startEditing = (message: CoachMessage) => {
    setSheet(null)
    setReplyTo(null)
    setEditing(message)
    setText(messageBody(message))
  }
  function stopEditing() {
    setEditing(null)
    setProblem(null)
    setText(drafts.get(conversationKey) ?? '')
  }
  const answer = (message: CoachMessage) => {
    setSheet(null)
    if (editing) stopEditing()
    setReplyTo(message)
  }

  /** Runs one upload; its result counts only if the same conversation is still open. */
  const work = async (label: string, job: () => Promise<Attachment | null>, then: (result: Attachment) => void) => {
    // A picture belongs to the conversation it was picked in: a late upload after navigating
    // elsewhere is dropped, never shown in the next conversation's draft.
    const forConversation = conversationKey
    setProblem(null)
    setWorking({ label, done: null })
    try {
      const result = await job()
      if (!result) return
      if (lastConversation.current === forConversation) then(result)
      else release(result)
    } catch (e) {
      if (lastConversation.current !== forConversation || (e instanceof DOMException && e.name === 'AbortError')) return
      setProblem(e instanceof PictureError || e instanceof VideoError ? t(e.message) : errorMessage(e))
    } finally {
      setWorking(null)
    }
  }
  const pickFile = (kind: 'image' | 'video' | 'document', file: File) => {
    setSheet(null)
    if (editing) stopEditing()
    if (kind === 'image') {
      void work(t('coach.pictures.uploading'), async () => {
        const blob = await shrinkPicture(file)
        const stored = await upload.mutateAsync(blob)
        return { type: 'image', id: stored.id, preview: URL.createObjectURL(blob) }
      }, attach)
    } else if (kind === 'video') {
      const control = new AbortController()
      videoWork.current = control
      const label = t('chat.video.preparing')
      void work(label, async () => {
        const video = await prepareVideo(file, (done) => setWorking({ label, done }), control.signal)
        setWorking({ label: t('chat.uploading'), done: null })
        const stored = await uploadFile(target, { ...video, kind: 'video' })
        return { type: 'file', kind: 'video', id: stored.id, name: t('chat.kinds.video') }
      }, attach)
    } else {
      if (file.size > MAX_FILE_BYTES) return setProblem(t('chat.document.tooLarge'))
      void work(t('chat.uploading'), async () => {
        const stored = await uploadFile(target, { blob: file, kind: 'document', name: file.name })
        return { type: 'file', kind: 'document', id: stored.id, name: file.name }
      }, attach)
    }
  }
  /** A voice message goes out as soon as it is uploaded; a failed upload can be repeated. */
  const [lostRecording, setLostRecording] = useState<Recording | null>(null)
  const sendRecording = (recording: Recording) => {
    const reply = replyTo
    setLostRecording(null)
    void work(t('chat.uploading'), async () => {
      try {
        const stored = await uploadFile(target, { ...recording, kind: 'voice' })
        return { type: 'file', kind: 'voice', id: stored.id, name: t('chat.kinds.voice') }
      } catch (e) {
        setLostRecording(recording)
        throw e
      }
    }, (file) => {
      setReplyTo(null)
      void deliver({ message: { id: uuid(), text: '', file_id: file.type === 'file' ? file.id : null, reply_to_id: reply?.id ?? null }, attachment: file, error: null })
    })
  }

  // ---- the screen ---------------------------------------------------------------------------

  const phone = useMediaQuery('(max-width: 979px)')
  const area = useVisualViewport()
  const covers = !!screen && phone
  useCloseOnBack(() => screen?.onBack(), covers && screen?.variant === 'tab')
  useEffect(() => {
    if (!covers) return
    // The page under the conversation stays still.
    const overflow = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => { document.documentElement.style.overflow = overflow }
  }, [covers])

  const side: ChatSide | undefined = screen && !readOnly ? { isCoach: screen.isCoach, clientId: screen.clientId } : undefined
  const peerName = screen?.name ?? t('chat.otherSide')
  const pinnedCount = state.data?.pinned ?? 0
  const pinned = usePinned(target, !!screen && pinnedCount > 0)
  const lastPinned = pinnedCount > 0 ? pinned.data?.[0] : undefined
  const selected = sheet && typeof sheet === 'object' && 'message' in sheet ? items.find((m) => m.id === sheet.message) : undefined
  const now = new Date()

  const act = (body: Parameters<typeof action.mutate>[0]) => action.mutate(body, { onSuccess: () => setSheet(null) })

  const list = (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={listRef}
        onScroll={(event) => {
          const box = event.currentTarget
          const { box: height, content } = measured.current
          if (height && (box.clientHeight !== height || box.scrollHeight !== content)) return
          readerNearBottom.current = nearChatBottom(box.scrollTop, box.clientHeight, box.scrollHeight)
          setAtBottom(readerNearBottom.current)
        }}
        className={`flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain ${screen ? 'px-3 py-3' : 'max-h-[55vh] min-h-40 rounded-xl bg-surface/60 p-3'}`}
      >
        {/* Few messages sit at the bottom, next to the field, as in any chat. */}
        <div ref={contentRef} role="log" aria-live="polite" className={`relative flex w-full flex-col gap-2 ${screen ? 'mt-auto' : ''}`}>
          {messages.isLoading && <p className="text-center text-sm text-muted">{t('common.loading')}</p>}
          {messages.isError && <FormError message={t('errors.loadFailed')} />}
          {messages.hasNextPage && (
            <Button variant="secondary" size="sm" className="self-center" disabled={messages.isFetchingNextPage} onClick={() => void loadOlder()}>
              {t(messages.isFetchingNextPage ? 'coach.loadingOlderMessages' : 'coach.loadOlderMessages')}
            </Button>
          )}
          {messages.data && items.length === 0 && !outgoing.length && <p className="py-6 text-center text-sm text-muted">{t(readOnly ? 'coach.noMessagesArchived' : 'coach.noMessages')}</p>}
          {items.map((message, i) => (
            <Fragment key={message.id}>
              {(i === 0 || dayKey(items[i - 1].created_at) !== dayKey(message.created_at)) && (
                <p className="my-1 self-center rounded-full bg-line/70 px-3 py-1 text-xs font-semibold text-muted">
                  {dayLabel(message.created_at, now, getFormatLocale(), { today: t('chat.today'), yesterday: t('chat.yesterday') })}
                </p>
              )}
              {message.id === unreadId && (
                <p data-unread className="my-1 flex items-center gap-3 text-xs font-bold text-accent before:h-px before:flex-1 before:bg-accent/50 after:h-px after:flex-1 after:bg-accent/50">{t('chat.unreadFrom')}</p>
              )}
              <MessageBubble
                message={message} selfId={selfId} peerName={peerName} side={side} highlighted={highlighted === message.id}
                status={fullConversation && state.data && message.sender_id === selfId ? deliveryStatus(message, state.data) : null}
                aboutWorkout={!workoutId} aboutWeek={!weekStart} workoutLink={workoutLink} weekLink={weekLink}
                onMenu={readOnly ? undefined : () => setSheet({ message: message.id })}
                onReply={readOnly ? undefined : () => answer(message)}
                onReaction={readOnly ? undefined : (emoji) => action.mutate({ id: message.id, do: 'react', emoji })}
                onOpenQuote={(id) => void showMessage(id)}
              />
            </Fragment>
          ))}
          {outgoing.filter((o) => !items.some((m) => m.id === o.message.id)).map((item) => (
            <div key={item.message.id} className="flex w-full flex-col items-end">
              <div className={`flex min-w-0 max-w-[84%] flex-col items-end ${item.error ? '' : 'opacity-70'}`}>
                <Bubble own>
                  <AttachmentView attachment={item.attachment} />
                  {item.message.text && <p className="whitespace-pre-wrap text-[15px] leading-snug [overflow-wrap:anywhere]">{item.message.text}</p>}
                  <p className="mt-1 flex justify-end text-muted"><Icon name="clock" className="size-3" /><span className="sr-only">{t('chat.sending')}</span></p>
                </Bubble>
                {item.error && (
                  <div className="mt-1 flex flex-col items-end">
                    <p role="alert" className="text-right text-xs text-danger">{t('chat.notSent')} {item.error}</p>
                    <span className="flex">
                      <button type="button" className="min-h-11 px-2" onClick={() => void deliver(item)}><span className="text-sm font-semibold underline">{t('common.retry')}</span></button>
                      <button type="button" className="min-h-11 px-2 text-danger" onClick={() => { release(item.attachment); setOutgoing((old) => old.filter((o) => o !== item)) }}><span className="text-sm font-semibold">{t('chat.discard')}</span></button>
                    </span>
                  </div>
                )}
              </div>
            </div>
          ))}
          {state.data?.typing && live && (
            <p className="flex items-center gap-1 self-start rounded-2xl rounded-bl-md bg-card px-3 py-3 ring-1 ring-line">
              <span className="sr-only">{t('chat.typing')}</span>
              {[0, 150, 300].map((delay) => <span key={delay} aria-hidden style={{ animationDelay: `${delay}ms` }} className="size-1.5 animate-bounce rounded-full bg-muted" />)}
            </p>
          )}
        </div>
      </div>
      {!atBottom && screen && (
        <button type="button" onClick={toBottom} aria-label={t('chat.toNewest')}
          className="absolute bottom-3 right-3 z-10 grid size-11 place-items-center rounded-full bg-card shadow-lg ring-1 ring-line active:bg-line"><Icon name="down" /></button>
      )}
    </div>
  )

  const above = (
    <>
      {(replyTo || editing) && (
        <div className="flex items-center gap-2 rounded-2xl bg-card py-2 pl-3 pr-1 ring-1 ring-line">
          <Quote name={editing ? t('chat.editing') : replyTo!.sender_id === selfId ? t('chat.replyingToYou') : t('chat.replyingTo', { name: peerName })}
            text={preview(messageKind((editing ?? replyTo)!), (editing ?? replyTo)!.text)} />
          <button type="button" onClick={() => (editing ? stopEditing() : setReplyTo(null))} aria-label={t('chat.cancel')} className="grid size-11 shrink-0 place-items-center rounded-full text-muted active:bg-line"><Icon name="close" /></button>
        </div>
      )}
      {attachment && (
        <div className="flex items-center gap-2 rounded-2xl bg-card py-2 pl-3 pr-1 ring-1 ring-line">
          <div className="min-w-0 flex-1"><AttachmentView attachment={attachment} /></div>
          <button type="button" onClick={() => attach(null)} aria-label={t('chat.attach.remove')} className="grid size-11 shrink-0 place-items-center rounded-full text-muted active:bg-line"><Icon name="close" /></button>
        </div>
      )}
      {working && (
        <div role="status" className="flex items-center gap-3 rounded-2xl bg-card py-1 pl-4 pr-1 text-sm ring-1 ring-line">
          <span className="min-w-0 flex-1 py-2">
            {working.label}{working.done !== null && ` ${Math.round(working.done * 100)}%`}
            <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-line"><span style={{ width: working.done === null ? '100%' : `${working.done * 100}%` }} className={`block h-full rounded-full bg-accent ${working.done === null ? 'animate-pulse' : ''}`} /></span>
          </span>
          {working.done !== null && <button type="button" onClick={() => videoWork.current?.abort()} aria-label={t('chat.cancel')} className="grid size-11 shrink-0 place-items-center rounded-full text-muted active:bg-line"><Icon name="close" /></button>}
        </div>
      )}
      <FormError message={problem} />
      {lostRecording && !working && <Button type="button" size="sm" variant="secondary" onClick={() => sendRecording(lostRecording)}>{t('chat.voice.retry')}</Button>}
    </>
  )
  const composer = readOnly ? <p className="py-1 text-center text-sm text-muted">{t('coachSpace.archiveReadOnly')}</p> : (
    <Composer
      value={text} onChange={changeText} onSubmit={submit} busy={!!working || (!!editing && action.isPending)} canSend={!!attachment && !editing} above={above}
      placeholder={t(screen?.isCoach ?? !!(clientId || connectionId) ? 'coach.messagePlaceholderToClient' : 'coach.messagePlaceholderToCoach')}
      focusKey={editing ? `e:${editing.id}` : replyTo ? `r:${replyTo.id}` : null}
      onRecorded={editing ? undefined : sendRecording}
      {...(screen ? { onAttach: () => setSheet('attach') } : { attach: <PictureButton disabled={!!working || !!attachment} onFile={(file) => pickFile('image', file)} /> })}
    />
  )

  const sheets = (
    <>
      {selected && (
        <MessageActions message={selected} selfId={selfId} busy={action.isPending} onClose={() => setSheet(null)}
          onReply={() => answer(selected)} onEdit={() => startEditing(selected)}
          onReact={(emoji) => act({ id: selected.id, do: 'react', emoji })}
          onPin={(value) => act({ id: selected.id, do: 'pin', pinned: value })}
          onDelete={() => { if (replyTo?.id === selected.id) setReplyTo(null); act({ id: selected.id, do: 'delete' }) }} />
      )}
      {sheet === 'attach' && side && (
        <AttachSheet isCoach={side.isCoach} onClose={() => setSheet(null)} onFile={pickFile} onCard={(type) => setSheet({ picker: type })}
          onQuickReplies={() => setSheet('quick')} onSchedule={() => setSheet('schedule')} />
      )}
      {sheet && typeof sheet === 'object' && 'picker' in sheet && side && (
        <CardPicker key={sheet.picker} type={sheet.picker} target={target} side={side} onBack={() => setSheet('attach')} onClose={() => setSheet(null)}
          onPick={(option) => { if (editing) stopEditing(); attach({ type: 'card', option }); setSheet(null) }} />
      )}
      {sheet === 'quick' && <QuickRepliesSheet onClose={() => setSheet(null)} onPick={(value) => { changeText(text.trim() ? `${text.trimEnd()}\n${value}` : value); setSheet(null) }} />}
      {sheet === 'schedule' && <ScheduleSheet target={target} draft={editing ? '' : text} onClose={() => setSheet(null)} onScheduled={() => changeText('')} />}
      {sheet === 'search' && <SearchSheet target={target} selfId={selfId} peerName={peerName} onOpen={(id) => void showMessage(id)} onClose={() => setSheet(null)} />}
      {sheet === 'pinned' && <PinnedSheet target={target} selfId={selfId} peerName={peerName} onOpen={(id) => void showMessage(id)} onClose={() => setSheet(null)} />}
      {sheet === 'shared' && <SharedSheet target={target} onClose={() => setSheet(null)} />}
      {sheet === 'menu' && screen && (
        <BottomSheet label={t('chat.options')} title={t('chat.options')} onClose={() => setSheet(null)}>
          <div className="mt-2 flex flex-col">
            <MenuRow icon="search" onClick={() => setSheet('search')}>{t('chat.search.title')}</MenuRow>
            <MenuRow icon="image" onClick={() => setSheet('shared')}>{t('chat.shared.title')}</MenuRow>
            <MenuRow icon="pin" onClick={() => setSheet('pinned')}>{t('chat.pinned')}</MenuRow>
            {!readOnly && state.data && (
              <MenuRow icon={state.data.muted ? 'bell' : 'bellOff'} disabled={settings.isPending} onClick={() => settings.mutate({ target, muted: !state.data!.muted }, { onSuccess: () => setSheet(null) })}>
                {t(state.data.muted ? 'chat.unmute' : 'chat.mute')}
              </MenuRow>
            )}
            {!readOnly && screen.isCoach && (
              <>
                <MenuRow icon="clock" onClick={() => setSheet('schedule')}>{t('chat.schedule.title')}{!!state.data?.scheduled && <span className="ml-auto rounded-full bg-brand-soft px-2 text-sm font-bold text-brand-dark">{state.data.scheduled}</span>}</MenuRow>
                {items.length > 0 && <MenuRow icon="unread" disabled={settings.isPending} onClick={() => settings.mutate({ target, unread: true }, { onSuccess: () => { setSheet(null); screen.onMarkedUnread?.() } })}>{t('chat.markUnread')}</MenuRow>}
                <MenuRow icon="person" onClick={() => navigate(`/trener/klijenti/${screen.clientId}`)}>{t('coachSpace.inbox.openClient')}</MenuRow>
              </>
            )}
          </div>
        </BottomSheet>
      )}
    </>
  )

  if (!screen) {
    return (
      <Card title={title ?? t('coach.messages')}>
        {list}
        <div className="mt-3">{composer}</div>
        {sheets}
      </Card>
    )
  }
  // While the keyboard is open the conversation is exactly the part of the screen above it.
  const fit: CSSProperties | undefined = covers && area?.keyboard ? { top: area.top, height: area.height, bottom: 'auto' } : undefined
  return (
    <section data-tab-swipe-ignore aria-label={t('chat.with', { name: screen.name })} style={fit}
      className={`chat-screen chat-screen--${screen.variant} ${fit ? 'chat-screen--typing' : ''}`}>
      <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-line bg-card/95 py-1.5 pl-1 pr-1.5 min-[980px]:pl-4">
        <button type="button" onClick={screen.onBack} aria-label={t('common.back')} className="grid size-11 shrink-0 place-items-center rounded-full active:bg-line min-[980px]:hidden"><Icon name="back" className="size-6" /></button>
        <Avatar name={screen.name || '?'} photo={screen.photo} muted={readOnly} />
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-bold leading-tight">{screen.name}</h1>
          <p className="truncate text-xs text-muted" aria-live="polite">
            {readOnly ? t('chat.archived') : state.data?.typing ? <span className="font-semibold text-accent">{t('chat.typing')}</span> : state.data?.muted ? t('chat.muted') : t(screen.isCoach ? 'chat.client' : 'chat.coach')}
          </p>
        </div>
        {screen.isCoach && !readOnly && (
          <Link to={`/trener/klijenti/${screen.clientId}?tab=plan`} aria-label={t('chat.openProgram')} title={t('chat.openProgram')}
            className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-sm font-semibold active:bg-line hover:bg-line/60 min-[480px]:bg-brand-soft min-[480px]:px-3 min-[480px]:text-brand-dark">
            <Icon name="program" /><span className="max-[479px]:hidden">{t('chat.cards.program')}</span>
          </Link>
        )}
        <button type="button" onClick={() => setSheet('menu')} aria-label={t('chat.options')} className="grid size-11 shrink-0 place-items-center rounded-full active:bg-line hover:bg-line/60"><Icon name="more" /></button>
      </header>
      {lastPinned && (
        <button type="button" onClick={() => (pinnedCount > 1 ? setSheet('pinned') : void showMessage(lastPinned.id))}
          className="flex min-h-11 shrink-0 items-center gap-2 border-b border-line bg-card/80 px-4 text-left active:bg-brand-soft">
          <Icon name="pin" className="size-4 text-accent" />
          <span className="min-w-0 flex-1 truncate text-sm">{preview(messageKind(lastPinned), lastPinned.text)}</span>
          {pinnedCount > 1 && <span className="shrink-0 rounded-full bg-brand-soft px-2 text-xs font-bold text-brand-dark">{pinnedCount}</span>}
        </button>
      )}
      {list}
      <footer className="chat-footer shrink-0 border-t border-line bg-surface px-3 pt-2">{composer}</footer>
      {sheets}
    </section>
  )
}

/** What is attached, small: above the field and on a message still being sent. */
function AttachmentView({ attachment }: { attachment: Attachment | null }): ReactNode {
  const { t } = useTranslation()
  if (!attachment) return null
  if (attachment.type === 'image') return <img src={attachment.preview} alt={t('coach.pictures.alt')} className="max-h-28 max-w-full rounded-lg object-contain" />
  if (attachment.type === 'card') return <CardView card={attachment.option} compact />
  return <p className="flex min-w-0 items-center gap-2 text-sm font-semibold"><Icon name={attachment.kind === 'voice' ? 'mic' : attachment.kind} className="size-5" /><span className="min-w-0 break-words">{attachment.name}</span></p>
}

function PictureButton({ disabled, onFile }: { disabled: boolean; onFile: (file: File) => void }) {
  const { t } = useTranslation()
  return (
    <label className={`grid size-11 shrink-0 cursor-pointer place-items-center rounded-full bg-surface ring-1 ring-line focus-within:outline-2 focus-within:outline-accent ${disabled ? 'pointer-events-none opacity-60' : ''}`}>
      <Icon name="image" />
      <input type="file" accept="image/*" aria-label={t('coach.pictures.add')} className="sr-only" disabled={disabled}
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onFile(file) }} />
    </label>
  )
}
