import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'

import coachPhoto from '../../assets/photos/coach.webp'
import { Button, Card, ChipTabs, FormError, PageHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { getFormatLocale } from '../../lib/format'
import { Avatar } from './Avatar'
import { CoachCardView } from './CoachCardView'
import { coachPhotoPath } from './pictures'
import { CoachMessages } from './CoachMessages'
import { MyBookingsCard } from '../schedule/MyBookingsCard'
import { MyPlanCard } from './MyPlanCard'
import { GoalSuggestions, IntakeInvite, MyCheckinCard } from './MyCoachTasks'
import { ServiceAgreements } from './ServiceAgreements'
import {
  useCoachDashboard, useDisconnectCoach, useUpdateCoachSharing,
  type CoachAssignment, type CoachCard, type CoachNote, type Connection, type Sharing,
} from './api'
import { normalizeInviteCode } from './workspace'
import { useMyRequests } from './directoryApi'
import { CoachPreviewList } from './FindCoach'
import { QrScanner } from './QrScanner'
import { SharingOptions } from './SharingOptions'
import { ShareResultCard } from './CoachResults'
import { SharedLine } from './Connected'
import { useCoachPlan } from '../diary/coachPlan'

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
        {data && !data.connection && <EndedByCoach rows={data.archived ?? []} />}
        {data && (data.connection
          ? <Collaboration connection={data.connection} coach={data.coach ?? null} notes={data.shared_notes ?? []} assignments={data.assignments}
              archived={data.archived ?? []} unread={data.connection_unread_messages ?? data.unread_messages ?? 0} />
          : <ConnectFlow />)}
        {/* With a coach, past collaborations are under Sharing; without one, at the bottom. */}
        {data && !data.connection && (data.archived?.length ?? 0) > 0 && <PastCollaborations rows={data.archived!} />}
      </div>
    </>
  )
}

/**
 * No coach yet: connect with one met in person (scan their QR code, or type the code they sent)
 * or find one. Both ways lead to /povezi/CODE, where the client sees the coach and confirms.
 */
function ConnectFlow() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  // Links of older app versions: /trener?kod=CODE.
  const legacy = normalizeInviteCode(params.get('kod') ?? '')
  const asked = params.get('povezi')
  const [scanning, setScanning] = useState(asked === 'skener')
  const [typing, setTyping] = useState(asked === 'kod')
  useEffect(() => {
    if (params.has('povezi')) setParams({}, { replace: true })
  }, [params, setParams])

  if (legacy) return <Navigate to={`/povezi/${legacy}`} replace />
  const open = (code: string) => navigate(`/povezi/${code}`)
  return (
    <>
      {/* Finding a coach first (what most people here want); connecting to one already met comes after. */}
      <FindCoachCard join={<JoinCard typing={typing} onScan={() => setScanning(true)} onType={() => setTyping(true)} onCode={open} />} />
      {scanning && (
        <QrScanner
          onCode={(code) => { setScanning(false); open(code) }}
          onClose={() => setScanning(false)}
          onTypeCode={() => { setScanning(false); setTyping(true) }}
        />
      )}
    </>
  )
}

/** Shown as typed: ABCD-EFGH. A pasted link or an old 16-character code is left as it is. */
function typedCode(value: string): string {
  if (value.includes('/')) return value.trim()
  const clean = value.toUpperCase().replace(/[^0-9A-Z]/g, '')
  if (clean.length > 8) return clean.slice(0, 16)
  return clean.length > 4 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : clean
}

function JoinCard({ typing, onScan, onType, onCode }: {
  typing: boolean
  onScan: () => void
  onType: () => void
  onCode: (code: string) => void
}) {
  const { t } = useTranslation()
  const [value, setValue] = useState('')
  const code = normalizeInviteCode(value)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (code) onCode(code)
  }
  return (
    <section className="app-card flex flex-col gap-3 !p-4" aria-labelledby="join-title">
      <div>
        <h2 id="join-title" className="text-lg font-bold">{t('coachSpace.join.cardTitle')}</h2>
        <p className="text-sm text-muted">{t('coachSpace.join.text')}</p>
      </div>
      {/* Side by side when both fit on one line; on a narrow phone each takes a full row
          instead of breaking "Skeniraj QR" into two lines. */}
      <div className="flex flex-wrap gap-2">
        <Button className="flex-1 whitespace-nowrap" onClick={onScan}><span className="inline-flex items-center gap-2"><QrIcon />{t('coachSpace.join.scan')}</span></Button>
        <Button variant="secondary" className="flex-1 whitespace-nowrap" onClick={onType} aria-expanded={typing}>{t('coachSpace.join.enterCode')}</Button>
      </div>
      {typing && (
        <form className="flex flex-col gap-2" onSubmit={submit} noValidate>
          <label htmlFor="invite-code" className="text-sm font-medium">{t('coachSpace.join.codeLabel')}</label>
          <input
            id="invite-code"
            name="invite-code"
            value={value}
            onChange={(e) => setValue(typedCode(e.target.value))}
            autoFocus
            autoCapitalize="characters"
            autoComplete="one-time-code"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            placeholder="ABCD-2345"
            aria-describedby="invite-code-hint"
            className="app-input min-h-14 w-full rounded-2xl border border-line bg-card px-4 text-center font-mono text-2xl tracking-[0.18em] outline-none focus:border-brand"
          />
          <p id="invite-code-hint" className="text-xs text-muted">{t('coachSpace.join.codeHint')}</p>
          <Button disabled={!code}>{t('coachSpace.join.next')}</Button>
        </form>
      )}
    </section>
  )
}

function QrIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
      <rect x="7" y="7" width="4" height="4" rx="1" /><rect x="13" y="13" width="4" height="4" rx="1" /><path d="M13 7h4v2M7 15v2h2" />
    </svg>
  )
}

const BENEFITS = ['plan', 'feedback', 'sessions', 'privacy'] as const

/** No coach yet: a request waiting (or its answer), discovery, and what a coach adds. */
function FindCoachCard({ join }: { join: ReactNode }) {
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
          <CoachPreviewList />
        </Card>
      )}

      {join}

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

const COLLAB_TABS = ['overview', 'messages', 'profile', 'sharing'] as const
type CollabTab = typeof COLLAB_TABS[number]

/**
 * The athlete with a coach: a short strip (who, since when, write a message), then one section at
 * a time instead of everything in one long page. The section is in the address (?odeljak=).
 */
function Collaboration({ connection, coach, notes, assignments, archived, unread }: {
  connection: Connection
  coach: CoachCard | null
  notes: CoachNote[]
  assignments: CoachAssignment[]
  archived: Connection[]
  unread: number
}) {
  const { t } = useTranslation()
  const [params, setParams] = useSearchParams()
  const requested = params.get('odeljak') as CollabTab | null
  const tab: CollabTab = requested && COLLAB_TABS.includes(requested) ? requested : 'overview'
  const open = (next: CollabTab) => setParams(next === 'overview' ? {} : { odeljak: next }, { replace: true })
  const name = coach?.name ?? connection.coach.name

  return (
    <>
      <section className="app-card flex items-center gap-3 !p-4" aria-label={t('coach.myCoach')}>
        <Avatar name={name || '?'} size="lg" photo={coach ? coachPhotoPath(coach) : null} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-muted">{t('coach.myCoach')}</p>
          <p className="truncate text-lg font-bold">{name}</p>
          <p className="text-xs text-muted">{t('coach.connectedAt', { date: dateLabel(connection.connected_at) })}</p>
        </div>
        <Button size="sm" variant={tab === 'messages' ? 'secondary' : 'primary'} onClick={() => open('messages')} aria-label={t('coach.writeMessage')}>
          {t('coach.writeShort')}
        </Button>
      </section>

      <ChipTabs label={t('coach.sections')} value={tab} onChange={open}
        items={COLLAB_TABS.map((value) => ({
          value,
          label: <>
            {t(`coach.tabs.${value}`)}
            {value === 'messages' && unread > 0 && (
              <span className="min-w-5 rounded-full bg-accent px-1.5 text-center text-xs font-bold text-white">{unread}</span>
            )}
          </>,
        }))} />

      {tab === 'overview' && (
        <>
          <Card>
            <SharedLine connection={connection} who="coach" />
            <button type="button" onClick={() => open('sharing')} className="mt-1 min-h-11 text-sm font-semibold text-brand-dark">{t('coach.shared.change')} ›</button>
          </Card>
          <IntakeInvite connectionId={connection.id} />
          <GoalSuggestions />
          <MyCheckinCard connectionId={connection.id} />
          <CoachNutritionPlanLink />
          <MyPlanCard />
          <MyBookingsCard />
          <ServiceAgreements key={connection.id} connectionId={connection.id} />
          {notes.length > 0 && <NotesFromCoach notes={notes} />}
          <AssignedWorkouts assignments={assignments} />
        </>
      )}
      {tab === 'messages' && (
        // The section's tab already says "Messages": no second title over the conversation.
        <CoachMessages key={connection.id} selfId={connection.client.id} workoutLink={(w) => `/trening/istorija/${w}`} weekLink={(w) => `/napredak/nedelja?od=${w}`}
          screen={{ name, photo: coach ? coachPhotoPath(coach) : null, variant: 'tab', isCoach: false, clientId: connection.client.id, onBack: () => open('overview') }} />
      )}
      {tab === 'profile' && (
        <Card>
          {coach ? <CoachCardView coach={coach} /> : <p className="text-lg font-semibold">{name}</p>}
        </Card>
      )}
      {tab === 'sharing' && (
        <>
          <ShareResultCard coachId={connection.coach.id} />
          <SharingAndEnd connection={connection} />
          {archived.length > 0 && <PastCollaborations rows={archived} />}
        </>
      )}
    </>
  )
}

/** The nutrition plan the coach sent, one tap away. */
function CoachNutritionPlanLink() {
  const { t } = useTranslation()
  const { data } = useCoachPlan()
  if (!data?.plan) return null
  return (
    <Link to="/ishrana/plan" className="app-card flex min-h-14 items-center gap-3 !p-4 active:bg-brand-soft">
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{t('coach.nutritionPlanFromCoach')}</span>
        <span className="block text-sm text-muted">{t('coach.nutritionPlanHint')}</span>
      </span>
      <span aria-hidden className="text-xl text-accent">›</span>
    </Link>
  )
}

/** The coach ended the collaboration lately: say so, instead of the coach silently missing. */
function EndedByCoach({ rows }: { rows: Connection[] }) {
  const { t } = useTranslation()
  const [now] = useState(() => Date.now())
  const last = rows[0]
  if (!last || last.ended_by !== 'coach' || !last.ended_at) return null
  if (now - new Date(last.ended_at).getTime() > 30 * 24 * 3600 * 1000) return null
  return (
    <p role="status" className="rounded-2xl bg-card p-4 text-sm ring-1 ring-line">
      {t('coach.endedByCoach', { name: last.coach.name, date: dateLabel(last.ended_at) })}
    </p>
  )
}

/** The coach's notes for the athlete: the latest ones, the rest on request. */
function NotesFromCoach({ notes }: { notes: CoachNote[] }) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  const shown = all ? notes : notes.slice(0, 2)
  return (
    <Card title={t('coachSpace.connect.notesFromCoach')}>
      <ul className="flex flex-col gap-2">
        {shown.map((note) => (
          <li key={note.id} className="rounded-xl bg-brand-soft/50 p-3 text-sm">
            <p className="whitespace-pre-wrap">{note.text}</p>
            <p className="mt-1 text-xs text-muted">{dateLabel(note.created_at)}</p>
          </li>
        ))}
      </ul>
      {notes.length > 2 && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll((v) => !v)}>
          {all ? t('coach.showLess') : t('coach.showAll', { count: notes.length })}
        </Button>
      )}
    </Card>
  )
}

/** Workouts the coach gave: the first few here, all of them are on the Training tab too. */
function AssignedWorkouts({ assignments }: { assignments: CoachAssignment[] }) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  const shown = all ? assignments : assignments.slice(0, 3)
  return (
    <Card title={t('coach.assignedRoutines')}>
      {assignments.length === 0 && <p className="text-sm text-muted">{t('coach.noAssignments')}</p>}
      <ul className="flex flex-col gap-2">
        {shown.map((assignment) => (
          <li key={assignment.id}>
            <Link to={`/trening/rutine/${assignment.routine_id}`} className="flex min-h-12 items-center justify-between rounded-xl border border-line px-4 font-semibold active:bg-brand-soft">
              <span className="truncate">{assignment.name}</span>
              <span className="text-muted" aria-hidden>›</span>
            </Link>
          </li>
        ))}
      </ul>
      {assignments.length > 3 && (
        <Button variant="ghost" size="sm" className="mt-2" onClick={() => setAll((v) => !v)}>
          {all ? t('coach.showLess') : t('coach.showAll', { count: assignments.length })}
        </Button>
      )}
      {assignments.length > 0 && <p className="mt-2 text-xs text-muted">{t('coach.routinesInTraining')}</p>}
    </Card>
  )
}

/** What the coach may see, and ending the collaboration. */
function SharingAndEnd({ connection }: { connection: Connection }) {
  const { t } = useTranslation()
  const disconnect = useDisconnectCoach()
  return (
    <>
      {/* The consent list carries its own title ("What your coach can see"). */}
      <Card>
        <ConnectedSharingSettings
          key={`${connection.id}:${connection.access_version ?? 0}:${connection.share_measurements}:${connection.share_nutrition}:${connection.share_readiness}:${connection.coach_sets_nutrition}`}
          connection={connection}
        />
        <p className="mt-2 text-xs text-muted">{t('coach.revokeAnytime')}</p>
      </Card>
      <Card>
        <p className="font-semibold">{t('coach.endTitle')}</p>
        <p className="mt-1 text-sm text-muted">{t('coach.endText')}</p>
        <Button variant="ghost" className="mt-2 w-full text-danger" disabled={disconnect.isPending} onClick={() => {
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
