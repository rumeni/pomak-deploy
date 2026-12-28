import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Card, Field, FormError, SelectField } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { formatDecimal, parseDecimal, toISODate } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { isCollaborationChanged } from './access'
import type { CoachClientDetails } from './api'
import { PROPOSAL_KINDS, useClientProposals, useProposeGoal, useWithdrawProposal, type GoalProposal, type ProposalKind } from './deskApi'
import { useClientGuard } from './guard'
import { planDate } from './plans'

const unitOf = (kind: string) => (kind === 'workouts_per_week' ? '' : kind === 'weight' ? ' kg' : ' cm')

/** The client's goals, and goals the coach suggests: the client decides whether to take one. */
export function ClientGoals({ clientId, data }: { clientId: string; data: CoachClientDetails }) {
  const { t } = useTranslation()
  const query = useClientProposals(clientId)
  const guard = useClientGuard(clientId, query, {
    key: ['coach-client-proposals', clientId], redact: (d) => ({ ...d, proposals: d.proposals.filter((p) => p.kind === 'workouts_per_week') }),
  })
  const withdraw = useWithdrawProposal(clientId)
  const [adding, setAdding] = useState(false)
  const proposals = guard.state === 'ok' ? query.data?.proposals ?? [] : []
  return (
    <Card title={t('coach.goals')}>
      {data.goals.length === 0 && <p className="text-muted">{t('coach.noGoals')}</p>}
      {data.goals.map((goal) => (
        <p key={goal.kind} className="py-1 text-sm">
          {t(`coach.goalKinds.${goal.kind}` as const, { defaultValue: goal.kind })}: <strong>{formatDecimal(Number(goal.target_value))}{unitOf(goal.kind)}</strong>
          {goal.target_date && <span className="text-muted"> · {t('desk.goals.until', { date: planDate(goal.target_date) })}</span>}
        </p>
      ))}
      {proposals.length > 0 && (
        <>
          <h3 className="mt-3 border-t border-line pt-3 text-sm font-semibold">{t('desk.goals.suggested')}</h3>
          <ul>
            {proposals.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 py-1 text-sm">
                <span><ProposalText proposal={p} /> · <span className="text-muted">{t(`desk.goals.status.${p.status}`)}</span></span>
                {p.status === 'pending' && (
                  <Button size="sm" variant="ghost" className="shrink-0" disabled={withdraw.isPending} onClick={() => withdraw.mutate(p.id)}>{t('desk.goals.withdraw')}</Button>
                )}
              </li>
            ))}
          </ul>
          <FormError message={withdraw.error ? errorMessage(withdraw.error) : null} />
        </>
      )}
      {adding && query.data
        ? <ProposalForm clientId={clientId} connectionId={query.data.access.connection_id} measurements={query.data.access.share_measurements} onDone={() => setAdding(false)} />
        : <Button variant="secondary" className="mt-3 w-full" disabled={!query.data || guard.state !== 'ok'} onClick={() => setAdding(true)}>{t('desk.goals.propose')}</Button>}
      <p className="mt-2 text-xs text-muted">{t('coach.sharedInformation')}</p>
    </Card>
  )
}

export function ProposalText({ proposal }: { proposal: GoalProposal }) {
  const { t } = useTranslation()
  return (
    <>
      {t(`coach.goalKinds.${proposal.kind}` as const, { defaultValue: proposal.kind })}: <strong>{formatDecimal(Number(proposal.target_value))}{unitOf(proposal.kind)}</strong>
      {proposal.target_date && ` · ${t('desk.goals.until', { date: planDate(proposal.target_date) })}`}
    </>
  )
}

function ProposalForm({ clientId, connectionId, measurements, onDone }: { clientId: string; connectionId: string; measurements: boolean; onDone: () => void }) {
  const { t } = useTranslation()
  const propose = useProposeGoal(clientId)
  // One ID per form: a retry after a lost answer never suggests the goal twice.
  const [id, setId] = useState(() => uuid())
  const [kind, setKind] = useState<ProposalKind>('workouts_per_week')
  const [value, setValue] = useState('')
  const [date, setDate] = useState('')
  const [note, setNote] = useState('')
  const number = parseDecimal(value)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (number === null) return
    propose.mutate({ id, connection_id: connectionId, kind, target_value: String(number), target_date: date || null, note: note.trim() }, { onSuccess: onDone })
  }
  const [tomorrow] = useState(() => toISODate(new Date(Date.now() + 86_400_000)))
  // Something else asked for is a new suggestion.
  const change = <T,>(set: (v: T) => void) => (v: T) => { set(v); setId(uuid()) }
  return (
    <form className="mt-3 flex flex-col gap-3 border-t border-line pt-3" onSubmit={submit} noValidate>
      <p className="text-sm text-muted">{t('desk.goals.hint')}</p>
      <SelectField label={t('desk.goals.kind')} name="proposal-kind" value={kind} onChange={(e) => change(setKind)(e.target.value as ProposalKind)}>
        {PROPOSAL_KINDS.filter((k) => measurements || k === 'workouts_per_week').map((k) => <option key={k} value={k}>{t(`coach.goalKinds.${k}` as const, { defaultValue: k })}</option>)}
      </SelectField>
      {!measurements && <p className="text-xs text-muted">{t('desk.goals.noMeasurements')}</p>}
      <div className="grid grid-cols-2 gap-2">
        <Field label={`${t('desk.goals.target')}${unitOf(kind) && ` (${unitOf(kind).trim()})`}`} name="proposal-value" inputMode="decimal" value={value} onChange={(e) => change(setValue)(e.target.value)} />
        <Field label={`${t('desk.goals.date')} (${t('common.optional')})`} name="proposal-date" type="date" min={tomorrow} value={date} onChange={(e) => change(setDate)(e.target.value)} />
      </div>
      <Field label={`${t('desk.goals.note')} (${t('common.optional')})`} name="proposal-note" maxLength={300} value={note} onChange={(e) => change(setNote)(e.target.value)} />
      <FormError message={isCollaborationChanged(propose.error) ? t('coachSpace.collaborationChanged') : propose.error ? errorMessage(propose.error) : null} />
      <div className="flex gap-2">
        <Button className="flex-1" disabled={number === null || propose.isPending}>{propose.isPending ? t('common.saving') : t('desk.goals.send')}</Button>
        <Button type="button" variant="ghost" onClick={onDone}>{t('desk.cancel')}</Button>
      </div>
    </form>
  )
}
