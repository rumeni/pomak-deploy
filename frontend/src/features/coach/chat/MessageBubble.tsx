import { Capacitor } from '@capacitor/core'
import { Haptics, ImpactStyle } from '@capacitor/haptics'
import { useRef, useState, type ReactNode, type TouchEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { getFormatLocale } from '../../../lib/format'
import { useLongPress } from '../../../lib/useLongPress'
import { useMediaQuery } from '../../../lib/useMediaQuery'
import type { CoachMessage } from '../api'
import { MessagePicture } from '../Picture'
import { planDate } from '../plans'
import { CardView } from './CardView'
import { DocumentMessage, VideoMessage } from './FileMessage'
import { Icon } from './icons'
import { cardLink, messageBody, messageKind, type DeliveryStatus } from './model'
import { VoiceMessage } from './VoiceMessage'
import { usePreview } from './words'

export interface ChatSide { isCoach: boolean; clientId: string }

const SWIPE_AT = 56
const SWIPE_MAX = 72

/** Dragging a message to the right answers it. Up and down stays the scrolling of the conversation. */
function useSwipeToReply(onReply: (() => void) | undefined) {
  const [offset, setOffset] = useState(0)
  const start = useRef<{ x: number; y: number; sideways: boolean } | null>(null)
  const reached = useRef(false)
  if (!onReply) return { offset: 0, handlers: {} }
  const end = () => {
    if (start.current && reached.current) onReply()
    start.current = null
    reached.current = false
    setOffset(0)
  }
  return {
    offset,
    handlers: {
      onTouchStart: (e: TouchEvent) => {
        const touch = e.touches[0]
        // The left edge is the phone's own "back" gesture; a slider inside keeps its drags.
        const slider = e.target instanceof Element && e.target.closest('input[type="range"]')
        start.current = e.touches.length === 1 && touch.clientX > 24 && !slider ? { x: touch.clientX, y: touch.clientY, sideways: false } : null
      },
      onTouchMove: (e: TouchEvent) => {
        const from = start.current
        if (!from) return
        const dx = e.touches[0].clientX - from.x
        const dy = e.touches[0].clientY - from.y
        if (!from.sideways) {
          if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { start.current = null; return }
          if (dx < 10 || dx < Math.abs(dy) * 1.5) return
          from.sideways = true
        }
        const now = dx >= SWIPE_AT
        if (now && !reached.current && Capacitor.isNativePlatform()) void Haptics.impact({ style: ImpactStyle.Light }).catch(() => undefined)
        reached.current = now
        setOffset(Math.min(SWIPE_MAX, Math.max(0, dx)))
      },
      onTouchEnd: end,
      onTouchCancel: () => { reached.current = false; end() },
    },
  }
}

function Ticks({ status }: { status: DeliveryStatus }) {
  const { t } = useTranslation()
  return (
    <span className={status === 'read' ? 'text-accent' : ''}>
      <svg viewBox="0 0 20 12" className="h-3 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        {status === 'sent' ? <path d="M5 6.5l3.5 3.5L15 2.5" /> : <path d="M1.5 6.5L5 10l6.5-7.5M8.5 9l1 1L16 2.5" />}
      </svg>
      <span className="sr-only">{t(`chat.status.${status}`)}</span>
    </span>
  )
}

/** The look shared by a sent message and one still on its way. */
export function Bubble({ own, highlighted = false, children }: { own: boolean; highlighted?: boolean; children: ReactNode }) {
  return (
    <div className={`min-w-0 max-w-full rounded-2xl px-3 py-2 transition-shadow ${own ? 'chat-bubble-own rounded-br-md' : 'rounded-bl-md bg-card ring-1 ring-line'} ${highlighted ? 'shadow-[0_0_0_3px_var(--color-accent)]' : ''}`}>
      {children}
    </div>
  )
}

export function Quote({ name, text, onClick }: { name: string; text: string; onClick?: () => void }) {
  const inside = (
    <span className="block min-w-0 border-l-4 border-accent pl-2">
      <span className="block truncate text-xs font-bold text-brand-dark">{name}</span>
      <span className="line-clamp-2 break-words text-xs text-muted">{text}</span>
    </span>
  )
  return onClick
    ? <button type="button" onClick={onClick} className="mb-1.5 block w-full rounded-lg bg-surface/70 px-2 py-1.5 text-left">{inside}</button>
    : <div className="min-w-0 flex-1">{inside}</div>
}

/**
 * One message with everything on it. Holding it (or the ⋯ beside it) opens what can be done;
 * dragging it to the right answers it.
 */
export function MessageBubble({ message, selfId, peerName, status, side, aboutWorkout, aboutWeek, workoutLink, weekLink, highlighted, onMenu, onReply, onReaction, onOpenQuote }: {
  message: CoachMessage
  selfId: string
  peerName: string
  /** One's own message: how far it got; null where that is not known. */
  status: DeliveryStatus | null
  /** Whose app this is, for the addresses cards open; none: cards do not open. */
  side?: ChatSide
  aboutWorkout: boolean
  aboutWeek: boolean
  workoutLink?: (workoutId: string) => string
  weekLink?: (weekStart: string) => string
  highlighted: boolean
  /** None in an archive: nothing can be changed there. */
  onMenu?: () => void
  onReply?: () => void
  onReaction?: (emoji: string | null) => void
  onOpenQuote: (id: string) => void
}) {
  const { t } = useTranslation()
  const preview = usePreview()
  const touch = useMediaQuery('(hover: none)')
  const own = message.sender_id === selfId
  const kind = messageKind(message)
  const gone = kind === 'deleted'
  const hold = useLongPress(() => { if (!gone) onMenu?.() })
  const swipe = useSwipeToReply(gone ? undefined : onReply)
  const body = messageBody(message)
  const time = new Date(message.created_at).toLocaleTimeString(getFormatLocale(), { hour: '2-digit', minute: '2-digit' })
  const reactions = message.reactions ?? []
  const emojis = [...new Set(reactions.map((r) => r.emoji))]
  const mine = reactions.find((r) => r.user_id === selfId)?.emoji ?? null
  const card = message.card

  return (
    <div id={`message-${message.id}`} className={`group relative flex w-full items-center gap-0.5 [touch-action:pan-y] ${own ? 'justify-end' : 'justify-start'}`} {...swipe.handlers}>
      {swipe.offset > 0 && (
        <span aria-hidden style={{ opacity: Math.min(1, swipe.offset / SWIPE_AT) }} className="absolute left-1 grid size-9 place-items-center rounded-full bg-brand-soft text-brand-dark"><Icon name="reply" /></span>
      )}
      <div style={swipe.offset ? { transform: `translateX(${swipe.offset}px)` } : undefined}
        className={`flex min-w-0 max-w-[84%] flex-col min-[980px]:max-w-[70%] ${own ? 'order-2 items-end' : 'items-start'} ${swipe.offset ? '' : 'transition-transform'}`}>
        <div className="min-w-0 max-w-full" {...(touch && onMenu && !gone ? hold : {})}>
          <Bubble own={own} highlighted={highlighted}>
            {aboutWorkout && message.workout && (
              workoutLink
                ? <Link to={workoutLink(message.workout.id)} className="mb-1 block text-xs font-semibold underline">{t('coachSpace.review.aboutWorkout', { name: message.workout.name })}</Link>
                : <p className="mb-1 text-xs font-semibold">{t('coachSpace.review.aboutWorkout', { name: message.workout.name })}</p>
            )}
            {aboutWeek && message.week_start && (
              weekLink
                ? <Link to={weekLink(message.week_start)} className="mb-1 block text-xs font-semibold underline">{t('coachSpace.week.aboutWeek', { date: planDate(message.week_start) })}</Link>
                : <p className="mb-1 text-xs font-semibold">{t('coachSpace.week.aboutWeek', { date: planDate(message.week_start) })}</p>
            )}
            {message.reply_to && (
              <Quote name={message.reply_to.sender_id === selfId ? t('chat.you') : peerName} text={preview(message.reply_to.kind, message.reply_to.text)}
                onClick={() => onOpenQuote(message.reply_to!.id)} />
            )}
            {gone && <p className="text-sm italic text-muted">{t('chat.deleted')}</p>}
            {message.image && <MessagePicture imageId={message.image.id} />}
            {message.file?.kind === 'voice' && <VoiceMessage file={message.file} />}
            {message.file?.kind === 'video' && <VideoMessage file={message.file} />}
            {message.file?.kind === 'document' && <DocumentMessage file={message.file} />}
            {card && (() => {
              const view = (
                <CardView card={card} action={side && <Icon name="chevron" className="size-4 text-muted" />}
                  picture={card.type === 'photo' ? <span className="mb-2 block"><MessagePicture path={`/coach/messages/${message.id}/photo/`} still /></span> : undefined} />
              )
              return side
                ? <Link to={cardLink(card, side)} className="block w-[min(17rem,66vw)] rounded-xl active:opacity-80">{view}</Link>
                : <div className="w-[min(17rem,66vw)]">{view}</div>
            })()}
            {body && <p className={`whitespace-pre-wrap text-[15px] leading-snug [overflow-wrap:anywhere] ${kind === 'text' ? '' : 'mt-1.5'}`}>{body}</p>}
            <p className="mt-1 flex items-center justify-end gap-1 text-[11px] leading-none tabular-nums text-muted">
              {message.pinned_at && <><Icon name="pin" className="size-3" /><span className="sr-only">{t('chat.pinnedOne')}</span></>}
              {message.edited_at && <span>{t('chat.edited')}</span>}
              <time dateTime={message.created_at}>{time}</time>
              {own && status && !gone && <Ticks status={status} />}
            </p>
          </Bubble>
        </div>
        {emojis.length > 0 && (
          <button type="button" disabled={!onReaction} onClick={() => (mine ? onReaction?.(null) : onMenu?.())}
            aria-label={t(mine ? 'chat.removeReaction' : 'chat.reactionsOf', { emoji: mine ?? emojis.join(' ') })}
            className="relative z-10 -mt-1.5 mx-2 flex min-h-7 items-center gap-0.5 rounded-full bg-card px-2 leading-none shadow-sm ring-1 ring-line">
            <span className="text-sm leading-none">{emojis.join(' ')}</span>{reactions.length > emojis.length && <span className="ml-0.5 text-xs font-semibold text-muted">{reactions.length}</span>}
          </button>
        )}
      </div>
      {onMenu && !gone && (
        <button type="button" onClick={onMenu} aria-label={t('chat.messageOptions')}
          className={`grid size-9 shrink-0 place-items-center rounded-full text-muted active:bg-line hover:bg-line ${own ? 'order-1' : ''} ${touch ? 'opacity-45' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-100'}`}>
          <Icon name="more" className="size-4" />
        </button>
      )}
    </div>
  )
}
