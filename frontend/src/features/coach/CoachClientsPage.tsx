import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'

import { Button, Card, ChipTabs, FormError } from '../../components/ui'
import { getFormatLocale } from '../../lib/format'
import { useCoachDashboard, type Connection } from './api'
import { isDeskFilter } from './board'
import { ClientDetail } from './ClientDetail'
import { ClientList as ActiveClients, type ListView } from './ClientList'
import { InviteSheet } from './InviteSheet'
import { CoachHeader } from './SpaceSwitch'
import { Avatar } from './Avatar'
import { coachReturnPath, matchesSearch } from './workspace'

type Filter = 'active' | 'paused' | 'invited' | 'archived'

/**
 * Clients: search and status, invitations. On a wide screen the selected client opens next to
 * the list (two columns); on a phone it is its own screen.
 */
export function CoachClientsPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const dashboard = useCoachDashboard()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('active')
  const [params, setParams] = useSearchParams()
  // `?prikaz=attention` (a count on the overview): only those clients at first.
  const [view, setView] = useState<ListView>(() => {
    const asked = params.get('prikaz')
    return { filter: isDeskFilter(asked) ? asked : null, sort: 'priority', tag: null }
  })
  // `?dodaj=1` (from the overview): open "Add a client" at once.
  const [inviting, setInviting] = useState<false | { id: string | null }>(() => (params.get('dodaj') ? { id: null } : false))
  // `&nazad=` (from another screen, e.g. assigning a program): closing the invitation goes back there.
  const [returnTo] = useState(() => coachReturnPath(params.get('nazad')))
  const navigate = useNavigate()
  const data = dashboard.data?.role === 'coach' ? dashboard.data : null
  useEffect(() => {
    if (params.has('dodaj')) setParams({}, { replace: true })
  }, [params, setParams])
  const closeInvite = () => {
    setInviting(false)
    if (returnTo) navigate(returnTo)
  }

  const list = (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {/* Next to the invite button the field is narrow on a phone: a magnifier and a one-word hint fit.
            On the narrowest phones the button goes under the field instead of squeezing it. */}
        <label className="flex min-h-12 min-w-0 grow basis-36 items-center gap-2 rounded-2xl border border-line bg-card px-3 focus-within:border-brand">
          <svg aria-hidden className="size-5 shrink-0 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('coachSpace.clients.searchShort')}
            aria-label={t('coachSpace.clients.search')}
            className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none"
          />
        </label>
        <Button className="grow whitespace-nowrap" onClick={() => setInviting({ id: null })} disabled={!data}>
          <span className="inline-flex items-center gap-1.5"><span aria-hidden className="text-xl leading-none">+</span>{t('coachSpace.clients.invite')}</span>
        </Button>
      </div>
      <ChipTabs label={t('coachSpace.clients.statusFilter')} value={filter} onChange={setFilter}
        items={(['active', 'paused', 'invited', 'archived'] as const).map((value) => ({
          value,
          label: <>{t(`coachSpace.clients.filters.${value}`)}{data && <span className="tabular-nums opacity-70">{count(data, value)}</span>}</>,
        }))} />
      {dashboard.isLoading && <p className="text-muted">{t('common.loading')}</p>}
      {dashboard.isError && !data && (
        <Card>
          <FormError message={t('errors.loadFailed')} />
          <Button variant="secondary" className="mt-3" onClick={() => void dashboard.refetch()}>{t('common.retry')}</Button>
        </Card>
      )}
      {data && <ClientTab data={data} filter={filter} query={query} view={view} onView={setView} selectedId={id} onInvite={(inviteId) => setInviting({ id: inviteId ?? null })} />}
    </div>
  )

  return (
    <>
      <div className={id ? 'max-[979px]:hidden' : ''}>
        <CoachHeader title={t('coachSpace.clients.title')} />
      </div>
      <div className={`px-4 pb-8 ${id ? 'min-[980px]:grid min-[980px]:grid-cols-[300px_minmax(0,1fr)] min-[980px]:items-start min-[980px]:gap-6' : ''}`}>
        <div className={id ? 'max-[979px]:hidden min-[980px]:sticky min-[980px]:top-4' : ''}>{list}</div>
        {id && <ClientDetail key={id} clientId={id} />}
      </div>
      {inviting && data && <InviteSheet invitations={data.invitations} initialId={inviting.id} onClose={closeInvite} />}
    </>
  )
}

type CoachData = Extract<NonNullable<ReturnType<typeof useCoachDashboard>['data']>, { role: 'coach' }>

function count(data: CoachData, filter: Filter): number {
  if (filter === 'invited') return data.invitations.length
  if (filter === 'archived') return data.archived_clients?.length ?? 0
  return data.clients.filter((c) => (c.status === 'paused') === (filter === 'paused')).length
}

function ClientTab({ data, filter, query, view, onView, selectedId, onInvite }: {
  data: CoachData
  filter: Filter
  query: string
  view: ListView
  onView: (view: ListView) => void
  selectedId?: string
  onInvite: (inviteId?: string) => void
}) {
  const { t } = useTranslation()
  if (filter === 'invited') {
    const rows = data.invitations.filter((i) => matchesSearch(i.label || '', query))
    if (!rows.length) return <Empty text={t('coachSpace.clients.noInvited')} action={<Button variant="secondary" onClick={() => onInvite()}>{t('coachSpace.clients.invite')}</Button>} />
    return (
      <ul className="flex flex-col gap-2">
        {rows.map((invite) => (
          <li key={invite.id}>
            <button type="button" onClick={() => onInvite(invite.id)} className="app-card flex w-full items-center gap-3 !p-3 text-left">
              <Avatar name={invite.label || '?'} muted />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{invite.label || t('coachSpace.invite.unnamed')}</span>
                <span className="block text-xs text-muted">{t('coachSpace.clients.invitedStatus')}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    )
  }
  if (filter === 'archived') {
    const rows = (data.archived_clients ?? []).filter((c) => matchesSearch(c.client.name, query))
    if (!rows.length) return <Empty text={t('coachSpace.clients.noArchived')} />
    return (
      <ul className="flex flex-col gap-2">
        {rows.map((c) => <ArchivedRow key={c.id} connection={c} />)}
      </ul>
    )
  }
  return <ActiveClients clients={data.clients} paused={filter === 'paused'} query={query} view={view} onView={onView} selectedId={selectedId} onInvite={() => onInvite()} />
}

function ArchivedRow({ connection }: { connection: Connection }) {
  const { t } = useTranslation()
  return (
    <li>
      <Link to={`/trener/arhiva/${connection.id}`} className="app-card flex items-center gap-3 !p-3">
        <Avatar name={connection.client.name} muted />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-semibold">{connection.client.name}</span>
          <span className="block text-xs text-muted">
            {t('coachSpace.clients.endedOn', { date: connection.ended_at ? new Date(connection.ended_at).toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) : '' })}
          </span>
        </span>
      </Link>
    </li>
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
