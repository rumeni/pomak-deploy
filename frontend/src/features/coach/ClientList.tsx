import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card, FormError, selectClass } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import type { ClientRow } from './api'
import { Avatar } from './Avatar'
import {
  adherenceText, allTags, DESK_FILTERS, DESK_SORTS, deskCounts, deskRows, filterDesk, reasonsOf, sortDesk,
  type BoardClient, type DeskFilter, type DeskRow, type DeskSort,
} from './board'
import { BulkMessageSheet } from './chat/CoachTools'
import { StatusChip } from './ClientStatus'
import { useBoard, useClientLabels } from './deskApi'
import { daysSince } from './tasks'

export interface ListView { filter: DeskFilter | null; sort: DeskSort; tag: string | null }

/**
 * Active or paused clients: what to do about each and why, narrowed by status or tag, in the order
 * the coach chooses. Several at once can get a message or a program (the same screens as for one).
 */
export function ClientList({ clients, paused, query, view, onView, selectedId, onInvite }: {
  clients: ClientRow[]
  paused: boolean
  query: string
  view: ListView
  onView: (view: ListView) => void
  selectedId?: string
  onInvite: () => void
}) {
  const { t } = useTranslation()
  const board = useBoard()
  const [picked, setPicked] = useState<Set<string> | null>(null)
  const [writing, setWriting] = useState(false)
  const all = deskRows(clients, board.clients)
  const mine = all.filter(({ row }) => (row.status === 'paused') === paused)
  const tags = allTags(mine)
  const counts = deskCounts(all)
  // The statuses are about active clients; a paused one has only its pause (and a tag).
  const filter = paused ? null : view.filter
  const tag = view.tag && tags.some((x) => x.toLowerCase() === view.tag!.toLowerCase()) ? view.tag : null
  const rows = sortDesk(filterDesk(mine, { query, filter, tag }), view.sort)
  const chosen = rows.filter(({ row }) => picked?.has(row.client.id))
  const toggle = (id: string) => setPicked((old) => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })

  if (!clients.length && !paused) {
    return <Empty text={t('coach.noClients')} action={<Button onClick={onInvite}>{t('coachSpace.clients.invite')}</Button>} />
  }
  return (
    <div className="flex flex-col gap-3">
      {mine.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {!paused && (
            <label className="min-w-0 flex-1 basis-full sm:basis-36">
              <span className="sr-only">{t('desk.list.show')}</span>
              <select className={selectClass} value={filter ?? ''} onChange={(e) => onView({ ...view, filter: (e.target.value || null) as DeskFilter | null })}>
                <option value="">{t('desk.list.everyone')}</option>
                {DESK_FILTERS.filter((f) => counts[f] > 0 || f === filter).map((f) => <option key={f} value={f}>{t(`desk.filter.${f}`)} ({counts[f]})</option>)}
              </select>
            </label>
          )}
          <label className="min-w-0 flex-1 basis-36">
            <span className="sr-only">{t('desk.list.sort')}</span>
            <select className={selectClass} value={view.sort} onChange={(e) => onView({ ...view, sort: e.target.value as DeskSort })}>
              {DESK_SORTS.map((s) => <option key={s} value={s}>{t(`desk.sort.${s}`)}</option>)}
            </select>
          </label>
          {tags.length > 0 && (
            <label className="min-w-0 flex-1 basis-36">
              <span className="sr-only">{t('desk.list.tag')}</span>
              <select className={selectClass} value={tag ?? ''} onChange={(e) => onView({ ...view, tag: e.target.value || null })}>
                <option value="">{t('desk.list.allTags')}</option>
                {tags.map((x) => <option key={x} value={x}>{x}</option>)}
              </select>
            </label>
          )}
        </div>
      )}
      {!paused && mine.length > 1 && (picked ? (
        <div role="group" aria-label={t('desk.bulk.title')} className="app-card sticky top-2 z-10 flex flex-wrap items-center gap-2 !p-3">
          <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm font-semibold">
            <input type="checkbox" className="size-5 accent-brand" checked={rows.length > 0 && chosen.length === rows.length}
              onChange={(e) => setPicked(new Set(e.target.checked ? rows.map(({ row }) => row.client.id) : []))} />
            {t('desk.bulk.chosen', { count: chosen.length })}
          </label>
          <span className="flex-1" />
          <Button size="sm" disabled={!chosen.length} onClick={() => setWriting(true)}>{t('desk.bulk.message')}</Button>
          {chosen.length > 0 && (
            <Link to={`/trener/programi/dodela?klijenti=${chosen.map(({ row }) => row.client.id).join(',')}`}
              className="app-button inline-flex min-h-10 items-center bg-brand-soft px-4 text-sm text-brand-dark">{t('coachSpace.plan.assignProgram')}</Link>
          )}
          <Button size="sm" variant="ghost" onClick={() => setPicked(null)}>{t('desk.cancel')}</Button>
        </div>
      ) : (
        <Button size="sm" variant="ghost" className="self-start" onClick={() => setPicked(new Set())}>{t('desk.bulk.start')}</Button>
      ))}
      {board.isError && !board.data && <p role="status" className="text-sm text-muted">{t('desk.boardFailed')}</p>}
      {rows.length === 0 && (
        <Empty text={t(query || filter || tag ? 'coachSpace.clients.noMatch' : paused ? 'coachSpace.clients.nonePaused' : 'desk.list.noActive')}
          action={(filter || tag) && <Button variant="secondary" onClick={() => onView({ ...view, filter: null, tag: null })}>{t('desk.list.clear')}</Button>} />
      )}
      <ul className="flex flex-col gap-2">
        {rows.map((r) => (
          <ClientItem key={r.row.id} desk={r} selected={r.row.client.id === selectedId}
            picked={picked ? picked.has(r.row.client.id) : null} onPick={() => toggle(r.row.client.id)} />
        ))}
      </ul>
      {writing && <BulkMessageSheet initial={chosen.map(({ row }) => row.client.id)} onClose={() => { setWriting(false); setPicked(null) }} />}
    </div>
  )
}

function ClientItem({ desk: { row, board }, selected, picked, onPick }: { desk: DeskRow; selected: boolean; picked: boolean | null; onPick: () => void }) {
  const { t } = useTranslation()
  const now = new Date()
  const name = row.client.name
  const last = row.last_workout_at
  const lastText = !last ? t('coachSpace.task.noWorkoutYet')
    : daysSince(last, now) === 0 ? t('coachSpace.clients.trainedToday')
      : t('coachSpace.clients.lastWorkout', { count: daysSince(last, now) })
  const reasons = board ? reasonsOf(board, t, now) : []
  const week = board && board.week.mode !== 'none' ? adherenceText(board.week, t).main : t('coachSpace.clients.thisWeek', { count: row.workouts_week ?? row.workouts_7d })
  const body = (
    <>
      <Avatar name={name} muted={row.status === 'paused'} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="min-w-0 truncate font-semibold">{name}</span>
          {board && <StatusChip status={board.status} />}
        </span>
        <span className="mt-0.5 block text-xs text-muted">
          {row.status === 'paused' ? t('coachSpace.clients.pausedStatus') : `${lastText} · ${week}`}
        </span>
        {reasons.length > 0 && row.status !== 'paused' && <span className="mt-0.5 block text-xs">{reasons.join(' · ')}</span>}
        {!!board?.tags.length && (
          <span className="mt-1 flex flex-wrap gap-1">
            {board.tags.map((tag) => <span key={tag} className="rounded-full bg-surface px-2 py-0.5 text-xs text-muted ring-1 ring-line">{tag}</span>)}
          </span>
        )}
      </span>
      {!!row.unread_messages && (
        <span className="flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-xs font-bold text-brand-dark" aria-label={t('coach.unread', { count: row.unread_messages })}>
          <svg viewBox="0 0 24 24" aria-hidden className="size-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinejoin="round"><path d="M4 5h16v11H9l-5 4z" /></svg>
          {row.unread_messages}
        </span>
      )}
    </>
  )
  const card = `app-card flex w-full items-center gap-3 !p-3 text-left ${selected || picked ? 'ring-2 ring-brand' : ''}`
  if (picked !== null) {
    return (
      <li>
        <label className={`${card} cursor-pointer`}>
          <input type="checkbox" checked={picked} onChange={onPick} aria-label={name} className="size-5 shrink-0 accent-brand" />
          {body}
        </label>
      </li>
    )
  }
  return (
    <li className="relative">
      <Link to={`/trener/klijenti/${row.client.id}`} aria-current={selected ? 'page' : undefined} className={`${card} ${board ? '!pr-12' : ''}`}>{body}</Link>
      {board && <FavoriteToggle board={board} name={name} className="absolute right-0.5 top-1/2 -translate-y-1/2" />}
    </li>
  )
}

/** The coach's own star; the client never sees it. */
export function FavoriteToggle({ board, name, className = '' }: { board: BoardClient; name: string; className?: string }) {
  const { t } = useTranslation()
  const labels = useClientLabels(board.client_id)
  return (
    <button type="button" aria-pressed={board.favorite} aria-label={t('desk.favorite', { name })} title={t('desk.favorite', { name })} disabled={labels.isPending}
      onClick={() => labels.mutate({ connection_id: board.connection_id, favorite: !board.favorite })}
      className={`grid size-11 place-items-center rounded-full active:bg-line ${board.favorite ? 'text-accent' : 'text-muted'} ${className}`}>
      <svg viewBox="0 0 24 24" aria-hidden className="size-5" fill={board.favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8} strokeLinejoin="round">
        <path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9-4.3-4.1 5.9-.8z" />
      </svg>
    </button>
  )
}

/** Private tags ("Online", "Takmičar"): typed one by one, for finding clients in the list. */
export function TagEditor({ board }: { board: BoardClient }) {
  const { t } = useTranslation()
  const labels = useClientLabels(board.client_id)
  const [text, setText] = useState('')
  const save = (tags: string[]) => labels.mutate({ connection_id: board.connection_id, tags }, { onSuccess: () => setText('') })
  const tag = text.trim()
  return (
    <Card title={t('desk.tags.title')}>
      <p className="mb-2 text-sm text-muted">{t('desk.tags.hint')}</p>
      {board.tags.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2">
          {board.tags.map((x) => (
            <li key={x} className="flex items-center rounded-full bg-surface pl-3 text-sm ring-1 ring-line">
              {x}
              <button type="button" aria-label={t('desk.tags.remove', { tag: x })} disabled={labels.isPending}
                onClick={() => save(board.tags.filter((y) => y !== x))} className="grid size-10 place-items-center rounded-full text-muted active:bg-line">✕</button>
            </li>
          ))}
        </ul>
      )}
      {board.tags.length < 8 && (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (tag) save([...board.tags, tag]) }}>
          <label htmlFor="new-tag" className="sr-only">{t('desk.tags.new')}</label>
          <input id="new-tag" value={text} maxLength={24} onChange={(e) => setText(e.target.value)} placeholder={t('desk.tags.new')} className={`${selectClass} min-w-0 flex-1`} />
          <Button disabled={!tag || labels.isPending}>{t('desk.tags.add')}</Button>
        </form>
      )}
      <FormError message={labels.error ? errorMessage(labels.error) : null} />
    </Card>
  )
}

function Empty({ text, action }: { text: string; action?: React.ReactNode }) {
  return (
    <Card className="text-center">
      <p className="text-muted">{text}</p>
      {action && <div className="mt-3">{action}</div>}
    </Card>
  )
}
