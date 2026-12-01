import { useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'

import coachPhoto from '../../assets/photos/coach.webp'
import { Button, Card, Field, FormError, PageHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { getFormatLocale } from '../../lib/format'
import { CoachCardView } from './CoachCardView'
import { CoachMessages } from './CoachMessages'
import { MyBookingsCard } from '../schedule/MyBookingsCard'
import { MyPlanCard } from './MyPlanCard'
import {
  useCoachDashboard, useConnectCoach, useDisconnectCoach, useInvitePreview, useUpdateCoachSharing,
  type CoachAssignment, type CoachCard, type CoachNote, type Connection, type Sharing,
} from './api'
import { normalizeInviteCode } from './workspace'
import { useMyRequests } from './directoryApi'
import { CoachPreviewList } from './FindCoach'
import { SharingOptions } from './SharingOptions'

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'short', year: 'numeric' })
}

/** The client's Coach tab: connect (seeing who the coach is first), or the collaboration. */
export function CoachPage() {
  const { t } = useTranslation()
  const dashboard = useCoachDashboard()
  const data = dashboard.data?.role === 'client' ? dashboard.data : null
  return (
    <>
      <PageHeader title={t('coach.title')} photo={coachPhoto} />
      <div className="flex flex-col gap-3 px-4 pb-8">
        {dashboard.isLoading && <p className="text-muted">{t('common.loading')}</p>}
        {dashboard.isError && !dashboard.data && (
          <Card><FormError message={t('errors.loadFailed')} /><Button variant="secondary" onClick={() => void dashboard.refetch()}>{t('common.retry')}</Button></Card>
        )}
        {data && (data.connection
          ? <Collaboration connection={data.connection} coach={data.coach ?? null} notes={data.shared_notes ?? []} assignments={data.assignments} />
          : <ConnectFlow />)}
        {data && (data.archived?.length ?? 0) > 0 && <PastCollaborations rows={data.archived!} />}
      </div>
    </>
  )
}

/** Code (typed, or from an invite link) → who the coach is → what to share → accept. */
function ConnectFlow() {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const fromLink = normalizeInviteCode(params.get('kod') ?? '')
  const [code, setCode] = useState(fromLink ?? '')
  const [checking, setChecking] = useState<string | null>(fromLink)
  const preview = useInvitePreview(checking)
  const connect = useConnectCoach()
  const [sharing, setSharing] = useState<Sharing>({ share_measurements: false, share_nutrition: false, share_readiness: false, coach_sets_nutrition: false })
  const [codeOpen, setCodeOpen] = useState(false)

  const onCheck = (e: FormEvent) => {
    e.preventDefault()
    setChecking(normalizeInviteCode(code))
  }
  const cancel = () => {
    setChecking(null)
    if (params.has('kod')) setParams({}, { replace: true })
  }

  if (checking && preview.data) {
    return (
      <Card title={t('coachSpace.connect.whoTitle')}>
        <CoachCardView coach={preview.data.coach} />
        <div className="mt-4 flex flex-col gap-3">
          <SharingOptions values={sharing} onChange={setSharing} />
          <FormError message={connect.error ? errorMessage(connect.error) : null} />
          <Button disabled={connect.isPending} onClick={() => connect.mutate({ code: checking, ...sharing }, {
            onSuccess: () => { if (params.has('kod')) setParams({}, { replace: true }) },
          })}>{t('coach.connect')}</Button>
          <Button variant="ghost" onClick={cancel}>{t('coachSpace.connect.notNow')}</Button>
        </div>
      </Card>
    )
  }
  return (
    <>
      <FindCoachCard />
      <CodeEntry open={codeOpen || !!checking} onOpen={() => setCodeOpen(true)}>
        <form className="flex flex-col gap-3" onSubmit={onCheck}>
          <Field label={t('coach.inviteCode')} name="invite-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={16} autoCapitalize="characters" autoComplete="off" placeholder="ABCD1234EF567890" required />
          <FormError message={checking && preview.error ? errorMessage(preview.error) : null} />
          <Button disabled={preview.isFetching || !normalizeInviteCode(code)}>{preview.isFetching ? t('common.loading') : t('coachSpace.connect.check')}</Button>
          <p className="text-xs text-muted">{t('coachSpace.connect.checkHint')}</p>
        </form>
      </CodeEntry>
    </>
  )
}

/** The invite code: a small row until tapped (most athletes come through the directory). */
function CodeEntry({ open, onOpen, children }: { open: boolean; onOpen: () => void; children: ReactNode }) {
  const { t } = useTranslation()
  if (!open) {
    return (
      <button type="button" onClick={onOpen} className="app-card flex min-h-14 w-full items-center justify-between gap-3 !p-4 text-left">
        <span>
          <span className="block font-semibold">{t('coachSpace.directory.haveCode')}</span>
          <span className="block text-sm text-muted">{t('coachSpace.directory.haveCodeText')}</span>
        </span>
        <span className="text-muted" aria-hidden>›</span>
      </button>
    )
  }
  return <Card title={t('coachSpace.directory.haveCode')}>{children}</Card>
}

const BENEFITS = ['plan', 'feedback', 'sessions', 'privacy'] as const

/** No coach yet: a request waiting (or its answer), what a coach adds, how it works, a few coaches. */
function FindCoachCard() {
  const { t } = useTranslation()
  const requests = useMyRequests()
  const latest = requests.data?.[0] ?? null
  return (
    <>
      {latest?.status === 'pending' && (
        <Link to={`/treneri/${latest.coach.id}`} className="app-card flex items-center justify-between gap-3 !p-4 ring-2 ring-accent/40">
          <span>
            <span className="block font-semibold">{t('coachSpace.directory.waitingTitle')}</span>
            <span className="block text-sm text-muted">{t('coachSpace.directory.waitingText', { name: latest.coach.name })}</span>
          </span>
          <span className="text-muted" aria-hidden>›</span>
        </Link>
      )}
      {latest?.status === 'declined' && (
        <p role="status" className="rounded-xl bg-surface px-4 py-3 text-sm">{t('coachSpace.directory.declinedText', { name: latest.coach.name })}</p>
      )}

      {latest?.status !== 'pending' && (
        <Card title={t('coachSpace.directory.findTitle')}>
          <ol className="mb-4 grid grid-cols-3 gap-2 text-center text-xs">
            {(['step1', 'step2', 'step3'] as const).map((step, i) => (
              <li key={step} className="flex flex-col items-center gap-1.5 rounded-xl bg-surface px-1.5 py-2.5">
                <span className="flex size-6 items-center justify-center rounded-full bg-brand text-[11px] font-bold text-white">{i + 1}</span>
                <span className="font-medium leading-tight">{t(`coachSpace.directory.${step}`)}</span>
              </li>
            ))}
          </ol>
          <CoachPreviewList />
        </Card>
      )}

      <Card title={t('coachSpace.directory.whyTitle')}>
        <ul className="flex flex-col gap-3">
          {BENEFITS.map((key) => (
            <li key={key} className="flex gap-3">
              <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-dark" aria-hidden>
                <BenefitIcon kind={key} />
              </span>
              <span className="text-sm">
                <span className="block font-semibold">{t(`coachSpace.directory.why_${key}`)}</span>
                <span className="block text-muted">{t(`coachSpace.directory.why_${key}Text`)}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </>
  )
}

function BenefitIcon({ kind }: { kind: typeof BENEFITS[number] }) {
  const paths = {
    plan: 'M8 3v3M16 3v3M4 8h16M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM8 12h3M8 16h6',
    feedback: 'M5 5h14a1 1 0 011 1v9a1 1 0 01-1 1h-7l-4 3v-3H5a1 1 0 01-1-1V6a1 1 0 011-1z',
    sessions: 'M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z',
    privacy: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3zM9 12l2 2 4-4',
  }
  return (
    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[kind]} />
    </svg>
  )
}

function Collaboration({ connection, coach, notes, assignments }: {
  connection: Connection
  coach: CoachCard | null
  notes: CoachNote[]
  assignments: CoachAssignment[]
}) {
  const { t } = useTranslation()
  const disconnect = useDisconnectCoach()
  return (
    <>
      <Card title={t('coach.myCoach')}>
        {coach ? <CoachCardView coach={coach} /> : <p className="text-lg font-semibold">{connection.coach.name}</p>}
        <p className="mt-3 text-sm text-muted">{t('coach.connectedAt', { date: dateLabel(connection.connected_at) })}</p>
      </Card>
      {notes.length > 0 && (
        <Card title={t('coachSpace.connect.notesFromCoach')}>
          <ul className="flex flex-col gap-2">
            {notes.map((note) => (
              <li key={note.id} className="rounded-xl bg-brand-soft/50 p-3 text-sm">
                <p className="whitespace-pre-wrap">{note.text}</p>
                <p className="mt-1 text-xs text-muted">{dateLabel(note.created_at)}</p>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <MyPlanCard />
      <MyBookingsCard />
      <Card title={t('coach.assignedRoutines')}>
        {assignments.length === 0 && <p className="text-muted">{t('coach.noAssignments')}</p>}
        {assignments.map((assignment) => (
          <Link key={assignment.id} to={`/trening/rutine/${assignment.routine_id}`} className="block rounded-xl border border-line px-4 py-3 font-semibold active:bg-brand-soft">
            {assignment.name} ›
          </Link>
        ))}
        <p className="mt-2 text-xs text-muted">{t('coach.routinesInTraining')}</p>
      </Card>
      <CoachMessages key={connection.id} selfId={connection.client.id} workoutLink={(w) => `/trening/istorija/${w}`} weekLink={(w) => `/napredak/nedelja?od=${w}`} />
      <Card title={t('coach.sharingTitle')}>
        <ConnectedSharingSettings
          key={`${connection.id}:${connection.access_version ?? 0}:${connection.share_measurements}:${connection.share_nutrition}:${connection.share_readiness}:${connection.coach_sets_nutrition}`}
          connection={connection}
        />
        <p className="mt-2 text-xs text-muted">{t('coach.revokeAnytime')}</p>
        <Button variant="ghost" className="mt-3 w-full text-danger" disabled={disconnect.isPending} onClick={() => {
          if (window.confirm(t('coach.disconnectConfirm'))) disconnect.mutate(undefined)
        }}>
          {t('coach.disconnect')}
        </Button>
        <FormError message={disconnect.error ? errorMessage(disconnect.error) : null} />
      </Card>
    </>
  )
}

function PastCollaborations({ rows }: { rows: Connection[] }) {
  const { t } = useTranslation()
  return (
    <Card title={t('coachSpace.connect.past')}>
      <ul className="flex flex-col gap-2">
        {rows.map((c) => (
          <li key={c.id}>
            <Link to={`/trener/arhiva/${c.id}`} className="flex min-h-12 items-center justify-between rounded-xl border border-line px-4 active:bg-brand-soft">
              <span>
                <span className="block font-semibold">{c.coach.name}</span>
                <span className="block text-xs text-muted">{t('coachSpace.clients.endedOn', { date: c.ended_at ? dateLabel(c.ended_at) : '' })}</span>
              </span>
              <span className="text-muted" aria-hidden>›</span>
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** Keyed by the server's consent values so even A → B → A polls cannot reuse an old draft. */
function ConnectedSharingSettings({ connection }: { connection: Connection }) {
  const { t } = useTranslation()
  const updateSharing = useUpdateCoachSharing()
  const [sharing, setSharing] = useState<Sharing>({
    share_measurements: connection.share_measurements,
    share_nutrition: connection.share_nutrition,
    share_readiness: connection.share_readiness ?? false,
    coach_sets_nutrition: connection.coach_sets_nutrition ?? false,
  })
  return (
    <>
      <SharingOptions values={sharing} onChange={setSharing} />
      <Button className="mt-3 w-full" variant="secondary" disabled={updateSharing.isPending} onClick={() => updateSharing.mutate(sharing)}>{t('coach.saveSharing')}</Button>
      <FormError message={updateSharing.error ? errorMessage(updateSharing.error) : null} />
    </>
  )
}
