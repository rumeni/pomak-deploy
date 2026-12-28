import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card, Field, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { parseDecimal } from '../../lib/format'
import { useCoachDashboard } from './api'
import { ProposalText } from './ClientGoals'
import { useAnswerProposal, useMyCheckinSetup, useMyIntake, useMyProposals, useSaveMyReminders, type GoalProposal } from './deskApi'
import { useGoals, useMeasurements, type Goal, type MeasurementKind } from '../progress/api'

/** On the client's Coach tab: the starting questionnaire, until it is filled in (then to change it). */
export function IntakeInvite({ connectionId }: { connectionId: string }) {
  const { t } = useTranslation()
  const intake = useMyIntake(true)
  if (!intake.data || intake.data.connection_id !== connectionId) return null
  const filled = !!intake.data.intake
  return (
    <Link to="/trener/upitnik" className="app-card flex min-h-14 items-center gap-3 !p-4 active:bg-brand-soft">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{t('desk.intake.title')}</span>
        <span className="block text-sm text-muted">{t(filled ? 'desk.intake.filled' : 'desk.intake.invite')}</span>
      </span>
      <span aria-hidden className="text-xl text-accent">›</span>
    </Link>
  )
}

/** The weekly check-in agreed with the coach, and the client's own choice about its reminder. */
export function MyCheckinCard({ connectionId }: { connectionId: string }) {
  const { t } = useTranslation()
  const setup = useMyCheckinSetup(true)
  const save = useSaveMyReminders()
  const data = setup.data
  if (!data || data.connection_id !== connectionId || data.weekday === null) return null
  return (
    <Card title={t('week.open')}>
      <p className="text-sm">{t('desk.checkin.mine', { day: t(`desk.weekday.${data.weekday}`) })}</p>
      <label className="mt-2 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input type="checkbox" className="size-5 accent-brand" checked={data.reminders} disabled={save.isPending}
          onChange={(e) => save.mutate({ connection_id: connectionId, reminders: e.target.checked })} />
        {t('desk.checkin.remindMe')}
      </label>
      <FormError message={save.error ? errorMessage(save.error) : null} />
      <Link to="/napredak/nedelja#osvrt" className="mt-1 inline-flex min-h-11 items-center text-sm font-semibold text-brand-dark">{t('desk.checkin.open')} ›</Link>
    </Card>
  )
}

/** Goals the coach suggests, waiting for an answer. Nothing becomes a goal until the client says so. */
export function GoalSuggestions() {
  const { t } = useTranslation()
  const dashboard = useCoachDashboard()
  const connectionId = dashboard.data?.role === 'client' ? dashboard.data.connection?.id : undefined
  const mine = useMyProposals(!!connectionId)
  const goals = useGoals()
  // Only of the coach he has now; a suggestion of an earlier one is gone with that collaboration.
  if (!connectionId || !mine.data || mine.data.connection_id !== connectionId || !mine.data.proposals.length) return null
  return (
    <section className="flex flex-col gap-2" aria-labelledby="suggested-goals">
      <h2 id="suggested-goals" className="font-semibold">{t('desk.goals.fromCoach', { name: mine.data.coach_name })}</h2>
      {mine.data.proposals.map((p) => (
        <Suggestion key={p.id} proposal={p} active={goals.data?.find((g) => g.kind === p.kind && g.status === 'active') ?? null} />
      ))}
    </section>
  )
}

function Suggestion({ proposal, active }: { proposal: GoalProposal; active: Goal | null }) {
  const { t } = useTranslation()
  const answer = useAnswerProposal()
  const [start, setStart] = useState('')
  const body = proposal.kind !== 'workouts_per_week'
  const measured = useMeasurements(proposal.kind as MeasurementKind, body)
  // A body goal starts from the last measured value; without one the client enters it here.
  const asksStart = body && measured.data?.length === 0
  const value = parseDecimal(start)
  const accept = () => {
    if (active && !window.confirm(t('desk.goals.replaceConfirm'))) return
    answer.mutate({ id: proposal.id, accept: true, replace: !!active, ...(asksStart && value !== null ? { start_value: String(value) } : {}) })
  }
  return (
    <Card>
      <p><ProposalText proposal={proposal} /></p>
      {proposal.note && <p className="mt-1 whitespace-pre-wrap text-sm text-muted">„{proposal.note}“</p>}
      {active && <p className="mt-1 text-xs text-muted">{t('desk.goals.hasOwn')}</p>}
      {asksStart && (
        <div className="mt-3">
          <Field label={t('desk.goals.startValue')} name={`start-${proposal.id}`} inputMode="decimal" value={start} onChange={(e) => setStart(e.target.value)} />
        </div>
      )}
      <FormError message={answer.error ? errorMessage(answer.error) : null} />
      <div className="mt-3 flex gap-2">
        <Button className="flex-1" disabled={answer.isPending || (body && !measured.data) || (asksStart && value === null)} onClick={accept}>{t('desk.goals.accept')}</Button>
        <Button variant="ghost" disabled={answer.isPending} onClick={() => answer.mutate({ id: proposal.id, accept: false })}>{t('desk.goals.decline')}</Button>
      </div>
    </Card>
  )
}
