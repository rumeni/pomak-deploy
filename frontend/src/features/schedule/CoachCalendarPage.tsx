import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card, ChipTabs, Field, FormError, selectClass } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { uuid } from '../../lib/uuid'
import { useCoachDashboard } from '../coach/api'
import { CoachHeader } from '../coach/SpaceSwitch'
import { NoClientsYet } from '../coach/NoClientsYet'
import { useAttendance, useBookingAction, useCalendar, useCreateBooking, useCreateSeries, useMoveBooking, useSaveSessionType, useSessionTypes, type Booking, type NewBooking, type ScheduleException } from './api'
import { BookingStatusChip } from './BookingStatusChip'
import { ZoneNote } from './ZoneNote'
import { addDays, dayKey, dayLabel, mondayOf, onDay, spanOnDay, suggestedStart, timeLabel, validDayTime, weekDays, zonedMoment } from './time'

/** The coach's week: sessions, requests to answer, closed and extra time (schedule zone). */
export function CoachCalendarPage() {
  const { t } = useTranslation()
  const today = dayKey(new Date())
  const [view, setView] = useState<'day' | 'week'>('week')
  // The day looked at; the week view shows the week it is in.
  const [day, setDay] = useState(today)
  const days = weekDays(mondayOf(day))
  const shown = view === 'day' ? [day] : days
  const step = view === 'day' ? 1 : 7
  const calendar = useCalendar(days[0], days[6])
  const [adding, setAdding] = useState(false)

  return (
    <>
      <CoachHeader title={t('schedule.calendar.title')} />
      <div className="flex flex-col gap-3 px-4 pb-8">
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setDay(addDays(day, -step))} aria-label={t(view === 'day' ? 'desk.calendar.previousDay' : 'schedule.calendar.previousWeek')}>‹</Button>
          <span className="min-w-0 flex-1 text-center text-sm font-semibold">{view === 'day' ? dayLabel(day) : `${dayLabel(days[0])} – ${dayLabel(days[6])}`}</span>
          <Button size="sm" variant="secondary" onClick={() => setDay(addDays(day, step))} aria-label={t(view === 'day' ? 'desk.calendar.nextDay' : 'schedule.calendar.nextWeek')}>›</Button>
          {!shown.includes(today) && <Button size="sm" variant="ghost" onClick={() => setDay(today)}>{t(view === 'day' ? 'desk.calendar.today' : 'schedule.calendar.thisWeek')}</Button>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" className="flex-1" onClick={() => setAdding((v) => !v)}>{t('schedule.calendar.newBooking')}</Button>
          <Link to="/trener/kalendar/podesavanja" className="app-button inline-flex min-h-10 items-center bg-brand-soft px-4 text-sm text-brand-dark">
            {t('schedule.calendar.settings')}
          </Link>
        </div>
        <ChipTabs label={t('desk.calendar.view')} kind="filters" value={view} onChange={setView}
          items={(['day', 'week'] as const).map((value) => ({ value, label: t(`desk.calendar.${value}`) }))} />
        <ZoneNote />

        {!!calendar.data?.requests && (
          <p role="status" className="rounded-xl bg-accent/15 px-4 py-3 text-sm font-semibold">
            {t('schedule.calendar.requests', { count: calendar.data.requests })}
          </p>
        )}
        {adding && <CoachBookingForm defaultDay={view === 'day' ? day : days.includes(today) ? today : days[0]} onDone={() => setAdding(false)} />}
        {calendar.isLoading && <p className="text-muted">{t('common.loading')}</p>}
        {calendar.isError && !calendar.data && (
          <Card>
            <FormError message={t('errors.loadFailed')} />
            <Button variant="secondary" className="mt-3" onClick={() => void calendar.refetch()}>{t('common.retry')}</Button>
          </Card>
        )}
        {calendar.data && shown.map((day) => (
          <DayCard key={day} day={day} today={day === today}
            bookings={onDay(calendar.data.bookings, day, (b) => b.starts_at, (b) => b.ends_at)}
            exceptions={onDay(calendar.data.exceptions, day, (e) => e.starts_at, (e) => e.ends_at)} />
        ))}
      </div>
    </>
  )
}

function DayCard({ day, today, bookings, exceptions }: { day: string; today: boolean; bookings: Booking[]; exceptions: ScheduleException[] }) {
  const { t } = useTranslation()
  const closedAllDay = exceptions.some((e) => e.kind === 'closed' && spanOnDay(e.starts_at, e.ends_at, day).wholeDay)
  // A day with nothing on it is one quiet line, so the days that do have sessions stand out.
  if (!bookings.length && !exceptions.length) {
    return (
      <section aria-label={dayLabel(day, true)} className={`flex min-h-11 items-center justify-between gap-3 rounded-2xl px-3 ${today ? 'bg-card ring-2 ring-brand' : 'ring-1 ring-line'}`}>
        <h2 className="text-sm font-semibold first-letter:uppercase">{dayLabel(day, true)}</h2>
        <p className="text-sm text-muted">{t('schedule.calendar.freeShort')}</p>
      </section>
    )
  }
  return (
    <section aria-label={dayLabel(day, true)} className={`app-card !p-3 ${today ? 'ring-2 ring-brand' : ''}`}>
      <h2 className="mb-2 text-sm font-bold first-letter:uppercase">{dayLabel(day, true)}</h2>
      {exceptions.map((e) => (
        <p key={e.id} className={`mb-2 rounded-lg px-3 py-1.5 text-xs font-semibold ${e.kind === 'closed' ? 'bg-line text-muted' : 'bg-brand-soft text-brand-dark'}`}>
          {e.kind === 'closed' ? t('schedule.exceptions.closed') : t('schedule.exceptions.open')}: <Span start={e.starts_at} end={e.ends_at} day={day} />
          {e.note ? ` · ${e.note}` : ''}
        </p>
      ))}
      {bookings.length === 0 && !closedAllDay && <p className="text-sm text-muted">{t('schedule.calendar.free')}</p>}
      <ul className="flex flex-col gap-2">
        {bookings.map((b) => <CoachBookingRow key={b.id} booking={b} day={day} />)}
      </ul>
    </section>
  )
}

/** 09:00–10:00, or clipped to the day: "do 12:00", "od 22:00", "ceo dan". */
function Span({ start, end, day }: { start: string; end: string; day: string }) {
  const { t } = useTranslation()
  const span = spanOnDay(start, end, day)
  if (span.wholeDay) return <>{t('schedule.calendar.allDay')}</>
  if (!span.from) return <>{t('schedule.calendar.until', { time: span.to })}</>
  if (!span.to) return <>{t('schedule.calendar.from', { time: span.from })}</>
  return <span className="tabular-nums">{span.from}–{span.to}</span>
}

function CoachBookingRow({ booking, day }: { booking: Booking; day: string }) {
  const { t } = useTranslation()
  const action = useBookingAction()
  const attendance = useAttendance()
  const [moving, setMoving] = useState(false)
  const noShow = () => {
    // From a package the session counts as used, unless the coach gives it back.
    const release = !!booking.package && window.confirm(t('desk.calendar.releaseQuestion', { name: booking.package.name }))
    attendance.mutate({ id: booking.id, attendance: 'no_show', release })
  }
  const ask = (key: string) => {
    const answer = window.prompt(t(key))
    return answer === null ? null : answer.trim().slice(0, 300)
  }
  const decline = () => {
    const reason = ask('schedule.calendar.declineReason')
    if (reason !== null) action.mutate({ id: booking.id, action: 'decline', reason })
  }
  const cancel = () => {
    const reason = ask('schedule.calendar.cancelReason')
    if (reason === null) return
    // With a package: does this cancellation still use a session from it (e.g. too late)?
    const charge = !!booking.package && window.confirm(t('schedule.calendar.chargeQuestion', { name: booking.package.name }))
    action.mutate({ id: booking.id, action: 'cancel', reason, charge })
  }
  const inactive = booking.status === 'cancelled' || booking.status === 'declined' || booking.expired
  return (
    <li className={`rounded-xl border border-line px-3 py-2 ${inactive ? 'opacity-60' : ''}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="font-semibold"><Span start={booking.starts_at} end={booking.ends_at} day={day} /></span>
        <BookingStatusChip status={booking.status} expired={booking.expired} />
      </div>
      <p className="text-sm">
        <Link to={`/trener/klijenti/${booking.client.id}`} className="font-semibold underline">{booking.client.name}</Link>
        {' · '}{booking.session_type.name}
        {booking.package && <span className="text-muted"> · {booking.package.name}</span>}
      </p>
      {booking.note && <p className="text-xs text-muted">„{booking.note}“</p>}
      {booking.cancel_reason && <p className="text-xs text-muted">{booking.cancel_reason}</p>}
      {booking.charged && <p className="text-xs text-muted">{t('schedule.calendar.charged')}</p>}
      {booking.moved && booking.status === 'confirmed' && <p className="text-xs text-muted">{t('desk.calendar.moved')}</p>}
      {booking.attendance && (
        <p className="text-xs font-semibold">
          {t(`desk.calendar.${booking.attendance}`)}{booking.released && <span className="font-normal text-muted"> · {t('desk.calendar.released')}</span>}
        </p>
      )}
      <FormError message={action.error ? errorMessage(action.error) : attendance.error ? errorMessage(attendance.error) : null} />
      <div className="mt-1 flex flex-wrap gap-2">
        {booking.can_record && !booking.attendance && (
          <>
            <Button size="sm" variant="secondary" disabled={attendance.isPending} onClick={() => attendance.mutate({ id: booking.id, attendance: 'attended' })}>{t('desk.calendar.markAttended')}</Button>
            <Button size="sm" variant="ghost" disabled={attendance.isPending} onClick={noShow}>{t('desk.calendar.markNoShow')}</Button>
          </>
        )}
        {booking.can_record && booking.attendance && (
          <Button size="sm" variant="ghost" disabled={attendance.isPending} onClick={() => attendance.mutate({ id: booking.id, attendance: '' })}>{t('desk.calendar.clearAttendance')}</Button>
        )}
        {booking.can_move && !moving && <Button size="sm" variant="ghost" onClick={() => setMoving(true)}>{t('desk.calendar.move')}</Button>}
        {booking.status === 'requested' && !booking.expired && (
          <>
            <Button size="sm" disabled={action.isPending} onClick={() => action.mutate({ id: booking.id, action: 'confirm' })}>{t('schedule.calendar.confirm')}</Button>
            <Button size="sm" variant="ghost" disabled={action.isPending} onClick={decline}>{t('schedule.calendar.decline')}</Button>
          </>
        )}
        {booking.status === 'confirmed' && booking.can_cancel && (
          <Button size="sm" variant="ghost" className="text-danger" disabled={action.isPending} onClick={cancel}>{t('schedule.cancel')}</Button>
        )}
        <Link to={`/trener/poruke/${booking.connection_id}`} aria-label={t('desk.messageTo', { name: booking.client.name })}
          className="inline-flex min-h-10 items-center px-3 text-sm font-semibold text-brand-dark">{t('coachSpace.client.message')}</Link>
      </div>
      {moving && <MoveForm booking={booking} onDone={() => setMoving(false)} />}
    </li>
  )
}

/** Another day or time for a session; the client is told, the package is not touched. */
function MoveForm({ booking, onDone }: { booking: Booking; onDone: () => void }) {
  const { t } = useTranslation()
  const move = useMoveBooking()
  // The time this form was opened for: if it changed meanwhile, the server refuses.
  const [from] = useState(booking.starts_at)
  const [day, setDay] = useState(() => dayKey(from))
  const [time, setTime] = useState(() => timeLabel(from))
  const valid = validDayTime(day, time)
  const same = valid && Date.parse(zonedMoment(day, time)) === Date.parse(from)
  return (
    <form className="mt-2 flex flex-col gap-2 border-t border-line pt-2" noValidate
      onSubmit={(e) => { e.preventDefault(); if (valid) move.mutate({ id: booking.id, starts_at: zonedMoment(day, time), expected_start: from }, { onSuccess: onDone }) }}>
      <div className="grid grid-cols-2 gap-2">
        <Field label={t('schedule.calendar.day')} name={`move-day-${booking.id}`} type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        <Field label={t('schedule.calendar.time')} name={`move-time-${booking.id}`} type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} />
      </div>
      <FormError message={move.error ? errorMessage(move.error) : null} />
      <div className="flex gap-2">
        <Button size="sm" disabled={!valid || same || move.isPending}>{move.isPending ? t('common.saving') : t('desk.calendar.saveMove')}</Button>
        <Button size="sm" type="button" variant="ghost" onClick={onDone}>{t('schedule.close')}</Button>
      </div>
    </form>
  )
}

/** The coach books a session for one of his clients, at any time he chooses (schedule zone). */
function CoachBookingForm({ defaultDay, onDone }: { defaultDay: string; onDone: () => void }) {
  const { t } = useTranslation()
  const dashboard = useCoachDashboard()
  const types = useSessionTypes()
  const create = useCreateBooking()
  const series = useCreateSeries()
  const addType = useSaveSessionType()
  const clients = dashboard.data?.role === 'coach' ? dashboard.data.clients : []
  const [connectionId, setConnectionId] = useState('')
  const [typeId, setTypeId] = useState('')
  const [start] = useState(() => suggestedStart(defaultDay))
  const [day, setDay] = useState(start.day)
  const [time, setTime] = useState(start.time)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  // Kept across a retry of the same booking: a lost answer never books twice.
  const [pending, setPending] = useState<NewBooking | null>(null)
  const [weeks, setWeeks] = useState(1)
  const [pendingSeries, setPendingSeries] = useState<{ key: string; ids: string[] } | null>(null)
  const [taken, setTaken] = useState<string[]>([])
  const chosenType = typeId || types.data?.[0]?.id || ''

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    if (!connectionId) return setError(t('schedule.calendar.chooseClient'))
    if (!chosenType) return setError(t('schedule.calendar.noTypes'))
    if (!validDayTime(day, time)) return setError(t('schedule.calendar.dayTimeRequired'))
    const body = { session_type_id: chosenType, starts_at: zonedMoment(day, time), note: note.trim(), connection_id: connectionId }
    setTaken([])
    if (weeks > 1) {
      const key = JSON.stringify([body, weeks])
      const ids = pendingSeries?.key === key ? pendingSeries.ids : Array.from({ length: weeks }, () => uuid())
      setPendingSeries({ key, ids })
      series.mutate({ ...body, ids }, {
        onSuccess: (result) => { setPendingSeries(null); if (result.taken.length) setTaken(result.taken); else onDone() },
      })
      return
    }
    const same = pending && pending.session_type_id === body.session_type_id && pending.starts_at === body.starts_at
      && pending.connection_id === body.connection_id && pending.note === body.note
    const request = same ? pending : { id: uuid(), ...body }
    setPending(request)
    create.mutate(request, { onSuccess: () => { setPending(null); onDone() } })
  }

  // A session is booked for a connected client: without one, the way to invite comes first.
  if (dashboard.data?.role === 'coach' && clients.length === 0) {
    return <Card title={t('schedule.calendar.newBooking')}><NoClientsYet text={t('schedule.calendar.noClientsYet')} returnTo="/trener/kalendar" /></Card>
  }

  return (
    <Card title={t('schedule.calendar.newBooking')}>
      <form className="flex flex-col gap-3" onSubmit={submit} noValidate>
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t('schedule.calendar.client')}
          <select className={selectClass} value={connectionId} onChange={(e) => setConnectionId(e.target.value)}>
            <option value="">{t('schedule.calendar.chooseClient')}</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.client.name}</option>)}
          </select>
        </label>
        {types.data && types.data.length === 0 ? (
          // A first booking should not wait on the settings screen: one usual type, a tap away.
          <div className="flex flex-col gap-2 rounded-xl bg-brand-soft p-3 text-sm">
            <p>{t('schedule.calendar.noTypesYet')}</p>
            <Button type="button" variant="secondary" disabled={addType.isPending}
              onClick={() => addType.mutate({ name: t('schedule.calendar.defaultTypeName'), duration_minutes: 60, mode: 'in_person' })}>
              {t('schedule.calendar.addDefaultType')}
            </Button>
            {addType.isError && <FormError message={errorMessage(addType.error)} />}
            <Link to="/trener/kalendar/podesavanja" className="text-brand-dark underline">{t('schedule.calendar.ownTypes')}</Link>
          </div>
        ) : (
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            {t('schedule.type')}
            <select className={selectClass} value={chosenType} onChange={(e) => setTypeId(e.target.value)}>
              {(types.data ?? []).map((x) => <option key={x.id} value={x.id}>{x.name} · {t('schedule.minutes', { count: x.duration_minutes })}</option>)}
            </select>
          </label>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('schedule.calendar.day')} name="booking-day" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
          <Field label={t('schedule.calendar.time')} name="booking-time" type="time" step={900} value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <Field label={`${t('schedule.note')} (${t('common.optional')})`} name="booking-note" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        <label className="flex flex-col gap-1.5 text-sm font-medium">
          {t('desk.calendar.repeat')}
          <select className={selectClass} value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
            <option value={1}>{t('desk.calendar.once')}</option>
            {Array.from({ length: 11 }, (_, i) => i + 2).map((n) => <option key={n} value={n}>{t('desk.calendar.weeks', { count: n })}</option>)}
          </select>
        </label>
        <p className="text-xs text-muted">{t('schedule.calendar.coachHint')}</p>
        {taken.length > 0 && (
          <p role="status" className="rounded-xl bg-accent/15 px-4 py-3 text-sm">
            {t('desk.calendar.taken', { days: taken.map((x) => dayLabel(dayKey(x))).join(', ') })}
          </p>
        )}
        <FormError message={error ?? (weeks > 1 ? series.error && errorMessage(series.error) : create.error && errorMessage(create.error)) ?? null} />
        <div className="flex gap-2">
          <Button className="flex-1" disabled={create.isPending || series.isPending || taken.length > 0}>{create.isPending || series.isPending ? t('common.saving') : t('schedule.calendar.book')}</Button>
          <Button type="button" variant="ghost" onClick={onDone}>{t('schedule.close')}</Button>
        </div>
      </form>
    </Card>
  )
}
