import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { getFormatLocale } from '../../lib/format'
import { shiftWeek, thisMonday } from '../progress/weeks'
import { SCHEDULE_TZ, dayKey, dayLabel, timeLabel } from '../schedule/time'
import { ONBOARDING_STEPS, programText, reasonsOf, type BoardClient } from './board'
import { AdherenceLine, StatusChip } from './ClientStatus'
import { useRemindCheckin } from './deskApi'
import { planDate } from './plans'

const weekdayName = (weekday: number) =>
  // 2024-01-01 was a Monday (weekday 0 on the server).
  new Date(Date.UTC(2024, 0, 1 + weekday)).toLocaleDateString(getFormatLocale(), { weekday: 'long', timeZone: 'UTC' })

/** Where the client stands now: status with its reasons, the weeks, the program and what comes next. */
export function ClientStanding({ board }: { board: BoardClient }) {
  const { t } = useTranslation()
  const reasons = reasonsOf(board, t, new Date())
  const client = `/trener/klijenti/${board.client_id}`
  const { program, next_booking: booking } = board
  const row = 'flex min-h-12 items-center justify-between gap-3 border-t border-line py-2'
  return (
    <Card title={t('desk.standing.title')}>
      <div className="flex flex-wrap items-center gap-2">
        <StatusChip status={board.status} />
        <p className="min-w-0 text-sm">{reasons.length ? reasons.join(' · ') : t('desk.standing.nothingWaiting')}</p>
      </div>
      {board.status !== 'paused' && (
        <div className="mt-3 grid gap-3 border-t border-line pt-3 min-[480px]:grid-cols-2">
          <AdherenceLine week={board.week} label={t('desk.period.week')} />
          <AdherenceLine week={board.last_week} label={t('desk.period.last_week')} />
        </div>
      )}
      <div className={`mt-3 ${row}`}>
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-muted">{t('desk.standing.program')}</span>
          <span className="block text-sm">{programText(program, t)}</span>
          {program.ends_on && program.state !== 'finished' && <span className="block text-xs text-muted">{t('desk.task.lastDay', { date: planDate(program.ends_on) })}</span>}
          {program.state !== 'upcoming' && program.upcoming && (
            <span className="block text-xs text-muted">{t('desk.program.next', { name: program.upcoming.name, date: planDate(program.upcoming.valid_from) })}</span>
          )}
        </span>
        <Link to={program.state === 'none' || program.state === 'finished' ? `/trener/programi/dodela?klijent=${board.client_id}` : `${client}?tab=plan`}
          className="flex min-h-11 shrink-0 items-center text-sm font-semibold text-brand-dark">
          {t(program.state === 'none' || program.state === 'finished' ? 'coachSpace.plan.assignProgram' : 'desk.openPlan')}
        </Link>
      </div>
      <div className={row}>
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-muted">{t('desk.standing.nextSession')}</span>
          <span className="block text-sm">
            {booking ? `${dayLabel(dayKey(booking.starts_at, SCHEDULE_TZ))} ${timeLabel(booking.starts_at)} · ${booking.name}${booking.status === 'requested' ? ` · ${t('desk.standing.requested')}` : ''}`
              : t('desk.standing.noSession')}
          </span>
        </span>
        <Link to="/trener/kalendar" className="flex min-h-11 shrink-0 items-center text-sm font-semibold text-brand-dark">{t('desk.openCalendar')}</Link>
      </div>
      <CheckinRow board={board} />
      <Onboarding board={board} />
    </Card>
  )
}

function CheckinRow({ board }: { board: BoardClient }) {
  const { t } = useTranslation()
  const remind = useRemindCheckin(board.client_id)
  const { checkin } = board
  const missing = checkin?.missing_week
  const monday = thisMonday(new Date())
  return (
    <div className="border-t border-line py-2">
      <div className="flex min-h-12 items-center justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-muted">{t('desk.standing.checkin')}</span>
          <span className="block text-sm">
            {!checkin ? t('desk.checkin.notAgreed')
              : missing ? t('desk.checkin.missing', { date: planDate(missing) })
                : checkin.this_week_received ? t('desk.checkin.received')
                  : t('desk.checkin.expected', { day: weekdayName(checkin.weekday), date: planDate(checkin.next_due) })}
          </span>
          {board.last_checkin && <span className="block text-xs text-muted">{t('desk.checkin.last', { date: planDate(board.last_checkin) })}</span>}
        </span>
        {missing && (missing === monday || missing === shiftWeek(monday, -1)) ? (
          <Button size="sm" variant="secondary" className="shrink-0" disabled={remind.isPending || remind.isSuccess}
            onClick={() => remind.mutate({ connection_id: board.connection_id, week: missing })}>{t(remind.isSuccess ? 'desk.reminded' : 'desk.remind')}</Button>
        ) : (
          <Link to={`/trener/klijenti/${board.client_id}?tab=collaboration`} className="flex min-h-11 shrink-0 items-center text-sm font-semibold text-brand-dark">
            {t(checkin ? 'desk.checkin.change' : 'desk.checkin.agree')}
          </Link>
        )}
      </div>
      <FormError message={remind.error ? errorMessage(remind.error) : null} />
    </div>
  )
}

/** The first steps of a collaboration, until all are done. Nothing in the app waits for them. */
function Onboarding({ board }: { board: BoardClient }) {
  const { t } = useTranslation()
  const done = ONBOARDING_STEPS.filter((step) => board.onboarding[step]).length
  if (done === ONBOARDING_STEPS.length) return null
  return (
    <div className="border-t border-line pt-3">
      <p className="text-xs font-semibold text-muted">{t('desk.onboarding.title', { done: done + 1, total: ONBOARDING_STEPS.length + 1 })}</p>
      <ul className="mt-1 grid gap-x-3 gap-y-1 text-sm min-[480px]:grid-cols-2">
        <Step done label={t('desk.onboarding.connected')} />
        {ONBOARDING_STEPS.map((step) => <Step key={step} done={board.onboarding[step]} label={t(`desk.onboarding.${step}`)} />)}
      </ul>
    </div>
  )
}

function Step({ done, label }: { done: boolean; label: string }) {
  const { t } = useTranslation()
  return (
    <li className={done ? '' : 'text-muted'}>
      <span aria-hidden className="mr-2 font-bold">{done ? '✓' : '○'}</span>{label}
      <span className="sr-only"> ({t(done ? 'desk.onboarding.done' : 'desk.onboarding.notDone')})</span>
    </li>
  )
}
