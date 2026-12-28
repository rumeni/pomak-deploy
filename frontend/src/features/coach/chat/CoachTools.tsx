import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../../components/BottomSheet'
import { Button, Field, FormError } from '../../../components/ui'
import { errorMessage } from '../../../lib/api'
import { getFormatLocale } from '../../../lib/format'
import { notify } from '../../../lib/toast'
import { uuid } from '../../../lib/uuid'
import { useCoachDashboard, type ChatTarget } from '../api'
import { Avatar } from '../Avatar'
import { matchesSearch } from '../workspace'
import { SearchField } from './CardPicker'
import {
  useBulkMessage, useDeleteQuickReply, useQuickReplies, useSaveQuickReply, useScheduleAction, useScheduled, type QuickReply, type ScheduledMessage,
} from './api'
import { Icon } from './icons'

function TextArea({ id, label, value, onChange, rows = 3 }: { id: string; label: string; value: string; onChange: (value: string) => void; rows?: number }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      <textarea id={id} value={value} rows={rows} maxLength={800} onChange={(e) => onChange(e.target.value)}
        className="app-input w-full resize-none rounded-2xl border border-line bg-card px-4 py-3 text-base outline-none focus:border-brand" />
    </div>
  )
}

const small = 'grid size-11 shrink-0 place-items-center rounded-full text-muted active:bg-line hover:bg-line/60'

/** The coach's prepared answers: a tap puts one into the message, where it can still be changed. */
export function QuickRepliesSheet({ onPick, onClose }: { onPick: (text: string) => void; onClose: () => void }) {
  const { t } = useTranslation()
  const replies = useQuickReplies()
  const save = useSaveQuickReply()
  const remove = useDeleteQuickReply()
  const [editing, setEditing] = useState<QuickReply | 'new' | null>(null)
  const [title, setTitle] = useState('')
  const [text, setText] = useState('')
  const open = (reply: QuickReply | 'new') => {
    setEditing(reply)
    setTitle(reply === 'new' ? '' : reply.title)
    setText(reply === 'new' ? '' : reply.text)
    save.reset()
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim() || save.isPending) return
    save.mutate({ ...(editing && editing !== 'new' ? { id: editing.id } : {}), title: title.trim(), text: text.trim() }, { onSuccess: () => setEditing(null) })
  }
  return (
    <BottomSheet label={t('chat.quick.title')} title={t('chat.quick.title')} onClose={onClose}>
      {editing ? (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-3">
          <Field label={`${t('chat.quick.name')} (${t('common.optional')})`} name="quick-title" value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} />
          <TextArea id="quick-text" label={t('chat.quick.text')} value={text} onChange={setText} rows={4} />
          <FormError message={save.error ? errorMessage(save.error) : null} />
          <div className="flex gap-2">
            <Button type="submit" className="flex-1" disabled={!text.trim() || save.isPending}>{t('common.save')}</Button>
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setEditing(null)}>{t('chat.cancel')}</Button>
          </div>
        </form>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {replies.isLoading && <p className="py-4 text-center text-sm text-muted">{t('common.loading')}</p>}
          <FormError message={replies.error ? errorMessage(replies.error) : remove.error ? errorMessage(remove.error) : null} />
          {replies.data?.length === 0 && <p className="py-4 text-center text-sm text-muted">{t('chat.quick.empty')}</p>}
          {replies.data?.map((reply) => (
            <div key={reply.id} className="flex items-center rounded-2xl border border-line bg-card pr-1">
              <button type="button" onClick={() => onPick(reply.text)} className="min-w-0 flex-1 rounded-2xl px-3 py-2.5 text-left active:bg-brand-soft">
                {reply.title && <span className="block truncate text-sm font-bold">{reply.title}</span>}
                <span className="line-clamp-2 break-words text-sm">{reply.text}</span>
              </button>
              <button type="button" className={small} aria-label={t('chat.quick.edit')} onClick={() => open(reply)}><Icon name="edit" className="size-4" /></button>
              <button type="button" className={small} aria-label={t('chat.quick.delete')} disabled={remove.isPending} onClick={() => remove.mutate(reply.id)}><Icon name="trash" className="size-4" /></button>
            </div>
          ))}
          <Button variant="secondary" onClick={() => open('new')}>{t('chat.quick.add')}</Button>
        </div>
      )}
    </BottomSheet>
  )
}

/** "2026-12-29T08:00" in the phone's own time, as a date-and-time field wants it. */
function localValue(date: Date): string {
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
}

function tomorrowMorning(): Date {
  const date = new Date()
  date.setDate(date.getDate() + 1)
  date.setHours(8, 0, 0, 0)
  return date
}

/** Writing a message for later, and the ones already waiting in this conversation. */
export function ScheduleSheet({ target, draft, onScheduled, onClose }: {
  target: ChatTarget
  /** What was already written in the conversation. */
  draft: string
  onScheduled: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const waiting = useScheduled(target)
  const action = useScheduleAction(target)
  const [id, setId] = useState(uuid)
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(draft)
  const [at, setAt] = useState(() => localValue(tomorrowMorning()))
  const when = at ? new Date(at) : null
  const reset = () => { setId(uuid()); setEditing(false); setText(''); setAt(localValue(tomorrowMorning())) }
  const edit = (item: ScheduledMessage) => { setId(item.id); setEditing(true); setText(item.text); setAt(localValue(new Date(item.send_at))); action.reset() }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim() || !when || Number.isNaN(when.getTime()) || action.isPending) return
    action.mutate({ do: editing ? 'update' : 'create', id, text: text.trim(), send_at: when.toISOString() }, {
      onSuccess: () => {
        notify('success', t('chat.schedule.done'))
        if (!editing) onScheduled()
        reset()
      },
    })
  }
  return (
    <BottomSheet label={t('chat.schedule.title')} title={t('chat.schedule.title')} onClose={onClose}>
      <form onSubmit={submit} className="mt-3 flex flex-col gap-3">
        <TextArea id="schedule-text" label={t('chat.schedule.text')} value={text} onChange={setText} />
        <Field label={t('chat.schedule.when')} name="schedule-at" type="datetime-local" value={at} min={localValue(new Date())} onChange={(e) => setAt(e.target.value)} />
        <FormError message={action.error ? errorMessage(action.error) : null} />
        <div className="flex gap-2">
          <Button type="submit" className="flex-1" disabled={!text.trim() || !at || action.isPending}>{t(editing ? 'common.save' : 'chat.schedule.submit')}</Button>
          {editing && <Button type="button" variant="secondary" className="flex-1" onClick={reset}>{t('chat.cancel')}</Button>}
        </div>
      </form>
      {!!waiting.data?.length && (
        <section className="mt-5">
          <h3 className="mb-2 text-sm font-semibold text-muted">{t('chat.schedule.waiting')}</h3>
          <ul className="flex flex-col gap-2">
            {waiting.data.map((item) => (
              <li key={item.id} className={`flex items-center rounded-2xl border bg-card py-2 pl-3 pr-1 ${editing && item.id === id ? 'border-brand' : 'border-line'}`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-bold text-brand-dark">{new Date(item.send_at).toLocaleString(getFormatLocale(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="line-clamp-2 break-words text-sm">{item.text}</span>
                </span>
                <button type="button" className={small} aria-label={t('chat.schedule.edit')} onClick={() => edit(item)}><Icon name="edit" className="size-4" /></button>
                <button type="button" className={small} aria-label={t('chat.schedule.cancel')} disabled={action.isPending}
                  onClick={() => { if (editing && item.id === id) reset(); action.mutate({ do: 'cancel', id: item.id }) }}><Icon name="trash" className="size-4" /></button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </BottomSheet>
  )
}

/** The same message to several clients; each gets it alone, in his own conversation. */
export function BulkMessageSheet({ onClose, initial }: { onClose: () => void; /** Clients already chosen in a list. */ initial?: string[] }) {
  const { t } = useTranslation()
  const dashboard = useCoachDashboard()
  const clients = dashboard.data?.role === 'coach' ? dashboard.data.clients : []
  const send = useBulkMessage()
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(initial))
  const [text, setText] = useState('')
  const [quick, setQuick] = useState(false)
  // The same request again after a lost answer sends nothing twice; changed content is a new one.
  const [request, setRequest] = useState({ id: uuid(), content: '' })
  const shown = clients.filter((c) => matchesSearch(c.client.name, query))
  const all = clients.length > 0 && clients.every((c) => chosen.has(c.client.id))
  const toggle = (id: string) => setChosen((old) => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim() || !chosen.size || send.isPending) return
    const client_ids = [...chosen].sort()
    const content = JSON.stringify([text.trim(), client_ids])
    const id = request.content === content ? request.id : uuid()
    setRequest({ id, content })
    send.mutate({ id, text: text.trim(), client_ids }, {
      onSuccess: ({ sent }) => { notify('success', t('chat.bulk.sent', { count: sent })); onClose() },
    })
  }
  if (quick) return <QuickRepliesSheet onPick={(value) => { setText(value); setQuick(false) }} onClose={() => setQuick(false)} />
  return (
    <BottomSheet label={t('chat.bulk.title')} title={t('chat.bulk.title')} onClose={onClose}>
      <form onSubmit={submit} className="mt-1 flex flex-col gap-3">
        <p className="text-sm text-muted">{t('chat.bulk.hint')}</p>
        {clients.length > 6 && <SearchField value={query} onChange={setQuery} label={t('coachSpace.clients.search')} />}
        <fieldset className="flex flex-col">
          <legend className="sr-only">{t('chat.bulk.who')}</legend>
          <label className="flex min-h-12 cursor-pointer items-center gap-3 border-b border-line px-1 font-semibold">
            <input type="checkbox" checked={all} onChange={() => setChosen(all ? new Set() : new Set(clients.map((c) => c.client.id)))} className="size-5 accent-brand" />
            {t('chat.bulk.everyone', { count: clients.length })}
          </label>
          <div className="max-h-56 overflow-y-auto overscroll-contain">
            {shown.map((c) => (
              <label key={c.id} className="flex min-h-14 cursor-pointer items-center gap-3 px-1">
                <input type="checkbox" checked={chosen.has(c.client.id)} onChange={() => toggle(c.client.id)} className="size-5 shrink-0 accent-brand" />
                <Avatar name={c.client.name} /><span className="min-w-0 truncate">{c.client.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <TextArea id="bulk-text" label={t('coach.newMessage')} value={text} onChange={setText} />
        <button type="button" onClick={() => setQuick(true)} className="flex min-h-11 items-center gap-2 self-start text-brand-dark"><Icon name="bolt" className="size-4" /><span className="text-sm font-semibold">{t('chat.quick.title')}</span></button>
        <FormError message={send.error ? errorMessage(send.error) : null} />
        <Button type="submit" disabled={!text.trim() || !chosen.size || send.isPending}>{t('chat.bulk.submit', { count: chosen.size })}</Button>
      </form>
    </BottomSheet>
  )
}
