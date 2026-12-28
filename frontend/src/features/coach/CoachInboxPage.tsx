import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, Card, ChipTabs, FormError } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { getFormatLocale } from '../../lib/format'
import { useConversations, type Conversation } from './api'
import { Avatar } from './Avatar'
import { useChatSettings } from './chat/api'
import { BulkMessageSheet } from './chat/CoachTools'
import { Icon } from './chat/icons'
import { MenuRow } from './chat/MessageActions'
import { matchesFilter, messageKind, type InboxFilter } from './chat/model'
import { usePreview } from './chat/words'
import { NoClientsYet } from './NoClientsYet'
import { CoachMessages } from './CoachMessages'
import { NotesPanel } from './ClientDetail'
import { CoachHeader } from './SpaceSwitch'
import { ShareResultCard } from './CoachResults'

function otherName(c: Conversation | { coach: { id: string; name: string }; client: { name: string } }, selfId: string) {
  return c.coach.id === selfId ? c.client.name : c.coach.name
}

/** All conversations: active ones first, then archived (read-only). Two columns on a wide screen. */
export function CoachInboxPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const { me } = useAuth()
  const conversations = useConversations()
  const rows = conversations.data ?? []
  const active = rows.filter((c) => c.status !== 'ended')
  const archived = rows.filter((c) => c.status === 'ended')
  const [filter, setFilter] = useState<InboxFilter>('all')
  const [bulk, setBulk] = useState(false)
  const shown = active.length > 1 ? active.filter((c) => matchesFilter(c, filter, me?.id ?? '')) : active
  const selected = rows.find((c) => c.id === id)

  const list = (
    <div className="flex flex-col gap-3">
      {conversations.isLoading && <p className="text-muted">{t('common.loading')}</p>}
      {conversations.isError && !conversations.data && (
        <Card>
          <FormError message={t('errors.loadFailed')} />
          <Button variant="secondary" className="mt-3" onClick={() => void conversations.refetch()}>{t('common.retry')}</Button>
        </Card>
      )}
      {conversations.data && rows.length === 0 && <Card><NoClientsYet text={t('coachSpace.inbox.empty')} /></Card>}
      {active.length > 1 && (
        <ChipTabs label={t('chat.inbox.filter')} kind="filters" value={filter} onChange={setFilter}
          items={(['all', 'unread', 'unanswered'] as const).map((value) => ({
            value,
            label: <>{t(`chat.inbox.${value}`)}{value !== 'all' && <span className="tabular-nums opacity-70">{active.filter((c) => matchesFilter(c, value, me?.id ?? '')).length}</span>}</>,
          }))} />
      )}
      {active.length > 0 && !shown.length && <Card><p className="text-center text-muted">{t(filter === 'unread' ? 'chat.inbox.noUnread' : 'chat.inbox.noUnanswered')}</p></Card>}
      {shown.length > 0 && <ConversationList rows={shown} selectedId={id} selfId={me?.id ?? ''} />}
      {archived.length > 0 && filter === 'all' && (
        <>
          <h2 className="mt-2 text-sm font-semibold text-muted">{t('coachSpace.inbox.archived')}</h2>
          <ConversationList rows={archived} selectedId={id} selfId={me?.id ?? ''} />
        </>
      )}
    </div>
  )

  return (
    <>
      <div className={id ? 'max-[979px]:hidden' : ''}>
        <CoachHeader title={t('coachSpace.inbox.title')} action={active.length > 0 && (
          <button type="button" onClick={() => setBulk(true)} aria-label={t('chat.bulk.title')} title={t('chat.bulk.title')}
            className="grid size-11 place-items-center rounded-full border border-line bg-card active:bg-brand-soft"><Icon name="people" /></button>
        )} />
      </div>
      <div className={`px-4 pb-8 ${id ? 'min-[980px]:grid min-[980px]:grid-cols-[300px_minmax(0,1fr)] min-[980px]:items-start min-[980px]:gap-6' : ''}`}>
        <div className={id ? 'max-[979px]:hidden' : ''}>{list}</div>
        {id && me && (
          selected ? <ConversationView key={selected.id} conversation={selected} selfId={me.id} />
            : conversations.data ? <Card><p className="text-muted">{t('coachSpace.inbox.notFound')}</p></Card>
              : null
        )}
      </div>
      {bulk && <BulkMessageSheet onClose={() => setBulk(false)} />}
    </>
  )
}

function ConversationList({ rows, selectedId, selfId }: { rows: Conversation[]; selectedId?: string; selfId: string }) {
  const { t } = useTranslation()
  const preview = usePreview()
  const settings = useChatSettings()
  const [menu, setMenu] = useState<Conversation | null>(null)
  const change = (body: { muted?: boolean; unread?: boolean }) => menu && settings.mutate({ target: { connectionId: menu.id }, ...body }, { onSuccess: () => setMenu(null) })
  return (
    <>
    <ul className="flex flex-col gap-2">
      {rows.map((c) => {
        const name = otherName(c, selfId)
        const last = c.last_message
        const attention = !!c.unread || !!c.marked_unread
        return (
          <li key={c.id} className="relative">
            <Link to={`/trener/poruke/${c.id}`} aria-current={c.id === selectedId ? 'page' : undefined}
              className={`app-card flex items-center gap-3 !p-3 ${c.status === 'ended' ? '' : '!pr-12'} ${c.id === selectedId ? 'ring-2 ring-brand' : ''}`}>
              <Avatar name={name} muted={c.status === 'ended'} />
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 font-semibold"><span className="truncate">{name}</span>{c.muted && <><Icon name="bellOff" className="size-3.5 text-muted" /><span className="sr-only">{t('chat.muted')}</span></>}</span>
                  {last && <span className="shrink-0 text-xs text-muted">{new Date(last.created_at).toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'short' })}</span>}
                </span>
                <span className={`block truncate text-sm ${attention ? 'font-semibold text-ink' : 'text-muted'}`}>
                  {last ? `${last.sender_id === selfId ? `${t('coachSpace.inbox.you')}: ` : ''}${preview(messageKind(last), last.text)}` : t(c.status === 'ended' ? 'coach.noMessagesArchived' : 'coach.noMessages')}
                </span>
              </span>
              {!c.unread && c.marked_unread && <span role="img" aria-label={t('chat.inbox.marked')} className="size-3 shrink-0 rounded-full bg-accent" />}
              {!!c.unread && (
                <span className="min-w-7 rounded-full bg-accent px-2 py-0.5 text-center text-xs font-bold text-white" aria-label={t('coach.unread', { count: c.unread })}>
                  {c.unread}
                </span>
              )}
            </Link>
            {c.status !== 'ended' && (
              <button type="button" onClick={() => setMenu(c)} aria-label={t('chat.inbox.optionsFor', { name })}
                className="absolute right-1 top-1/2 grid size-11 -translate-y-1/2 place-items-center rounded-full text-muted active:bg-line hover:bg-line/60"><Icon name="more" className="size-4" /></button>
            )}
          </li>
        )
      })}
    </ul>
    {menu && (
      <BottomSheet label={t('chat.options')} title={otherName(menu, selfId)} onClose={() => setMenu(null)}>
        <div className="mt-2 flex flex-col">
          {menu.last_message && !menu.unread && (
            <MenuRow icon="unread" disabled={settings.isPending} onClick={() => change({ unread: !menu.marked_unread })}>{t(menu.marked_unread ? 'chat.markReadAgain' : 'chat.markUnread')}</MenuRow>
          )}
          <MenuRow icon={menu.muted ? 'bell' : 'bellOff'} disabled={settings.isPending} onClick={() => change({ muted: !menu.muted })}>{t(menu.muted ? 'chat.unmute' : 'chat.mute')}</MenuRow>
        </div>
      </BottomSheet>
    )}
    </>
  )
}

function ConversationView({ conversation, selfId }: { conversation: Conversation; selfId: string }) {
  const navigate = useNavigate()
  const ended = conversation.status === 'ended'
  const isCoach = conversation.coach.id === selfId
  const toList = () => navigate('/trener/poruke')
  return (
    <CoachMessages
      selfId={selfId} connectionId={conversation.id} readOnly={ended}
      workoutLink={ended ? undefined : isCoach ? (w) => `/trener/klijenti/${conversation.client.id}/trening/${w}` : (w) => `/trening/istorija/${w}`}
      weekLink={ended ? undefined : isCoach ? (w) => `/trener/klijenti/${conversation.client.id}/nedelja?od=${w}` : (w) => `/napredak/nedelja?od=${w}`}
      screen={{ name: otherName(conversation, selfId), variant: 'inbox', isCoach, clientId: conversation.client.id, onBack: toList, onMarkedUnread: toList }}
    />
  )
}

/**
 * An ended collaboration, for either side: the conversation (read-only) and the notes - all of
 * the coach's own for the coach, only the shared ones for the client.
 */
export function ArchivePage() {
  const { t } = useTranslation()
  const { connectionId } = useParams()
  const { me } = useAuth()
  const navigate = useNavigate()
  const conversations = useConversations()
  const conversation = conversations.data?.find((c) => c.id === connectionId)
  if (!me || !connectionId) return null
  return (
    <div className="flex flex-col gap-3 px-4 pb-8 pt-4">
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => navigate(-1)} aria-label={t('common.back')} className="flex size-11 items-center justify-center rounded-full active:bg-line">
          <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg>
        </button>
        <h1 className="min-w-0 flex-1 truncate text-2xl font-extrabold tracking-tight">
          {conversation ? otherName(conversation, me.id) : t('coachSpace.archive.title')}
        </h1>
      </div>
      {conversations.isLoading && <p className="text-muted">{t('common.loading')}</p>}
      {conversations.data && !conversation && <Card><p className="text-muted">{t('coachSpace.inbox.notFound')}</p></Card>}
      {conversation && (
        <>
          <p className="text-sm text-muted">
            {conversation.status === 'ended'
              ? t('coachSpace.archive.endedNotice', { date: conversation.ended_at ? new Date(conversation.ended_at).toLocaleDateString(getFormatLocale()) : '' })
              : t('coachSpace.archive.stillActive')}
          </p>
          <CoachMessages selfId={me.id} connectionId={conversation.id} readOnly={conversation.status === 'ended'} />
          <NotesPanel connectionId={conversation.id} readOnly />
          {/* The client can still change or withdraw a result shared on this coach's profile. */}
          {conversation.client.id === me.id && <ShareResultCard coachId={conversation.coach.id} />}
        </>
      )}
    </div>
  )
}
