import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { Button, Card, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { accessRegistry, dashboardAccess, visibleTaskList } from './access'
import { useCoachDashboard, useCoachTasks, useTaskAction } from './api'
import { CoachHeader } from './SpaceSwitch'
import { taskLink } from './taskLink'
import { taskText } from './taskText'
import { groupTasks, type CoachTask, type TaskState } from './tasks'
import { initials } from './workspace'
import { useAnswerRequest, useCoachRequests, type ConnectionRequest } from './directoryApi'
import { CoachStatsSummary } from './CoachStats'

/** The coach's overview: a few numbers, then the list of things to look at. */
export function CoachHomePage() {
  const { t } = useTranslation()
  const dashboard = useCoachDashboard()
  const tasks = useCoachTasks()
  const [view, setView] = useState<TaskState>('open')
  const data = dashboard.data?.role === 'coach' ? dashboard.data : null
  // Tasks of clients no longer listed, or readiness tasks without that consent, never show.
  const registry = accessRegistry(useQueryClient())
  const groups = groupTasks(visibleTaskList(tasks.data ?? [], dashboardAccess(dashboard.data, registry), registry))
  const activeClients = data?.clients.filter((c) => c.status !== 'paused').length ?? 0
  // A new coach: one thing to do, inviting the first client; nothing to review yet.
  const noClients = !!data && data.clients.length === 0

  return (
    <>
      <CoachHeader title={t('coachSpace.overviewTitle')} />
      <div className="flex flex-col gap-3 px-4 pb-8">
        <div className="hero-panel grid grid-cols-2 gap-2 !p-3 min-[560px]:grid-cols-4" aria-live="polite">
          <span className="topo-layer" aria-hidden />
          <Stat value={data ? activeClients : null} label={t('coachSpace.stats.activeClients')} to="/trener/klijenti" />
          <Stat value={data?.workouts_today ?? null} label={t('coachSpace.stats.workoutsToday')} />
          <Stat value={tasks.data ? groups.open.length : null} label={t('coachSpace.stats.toReview')} />
          <Stat value={data?.bookings_today ?? null} label={t('coachSpace.stats.sessionsToday')} to="/trener/kalendar" />
        </div>

        <div className="coach-home-grid">
        <div className="flex min-w-0 flex-col gap-3">
        {noClients ? (
          <section className="app-card !p-5" aria-labelledby="first-client-title">
            <h2 id="first-client-title" className="text-lg font-bold tracking-tight">{t('coachSpace.inviteFirstClient')}</h2>
            <p className="mt-1 text-sm text-muted">{t('coachSpace.firstClient.text')}</p>
            <Link to="/trener/klijenti?dodaj=1" className="app-button app-button-primary mt-4 flex min-h-12 items-center justify-center bg-brand px-5 font-semibold text-white active:bg-brand-dark">
              {t('coachSpace.inviteFirstClient')}
            </Link>
          </section>
        ) : (
          <Link to="/trener/klijenti?dodaj=1" className="app-card flex items-center gap-3 !p-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-accent text-2xl leading-none text-white" aria-hidden>+</span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{t('coachSpace.invite.title')}</span>
              <span className="block text-sm text-muted">{t('coachSpace.invite.homeHint')}</span>
            </span>
            <span className="text-muted" aria-hidden>›</span>
          </Link>
        )}
        <ConnectionRequests />
        <CoachStatsSummary />
        {!!data?.booking_requests && (
          <Link to="/trener/kalendar" className="app-card flex items-center justify-between gap-3 !p-4">
            <span className="font-semibold">{t('schedule.calendar.requests', { count: data.booking_requests })}</span>
            <span className="text-muted" aria-hidden>›</span>
          </Link>
        )}
        {!!data?.unread_messages && (
          <Link to="/trener/poruke" className="app-card flex items-center justify-between gap-3 !p-4">
            <span className="font-semibold">{t('coach.unread', { count: data.unread_messages })}</span>
            <span className="text-sm text-muted">
              {data.clients.filter((c) => c.unread_messages).map((c) => c.client.name).join(', ')}
            </span>
          </Link>
        )}

        </div>
        <div className="flex min-w-0 flex-col gap-3">
        {noClients && groups.open.length === 0 && groups.snoozed.length === 0 && groups.done.length === 0 ? (
          <Card>
            <p className="font-semibold">{t('coachSpace.firstClient.reviewTitle')}</p>
            <p className="mt-1 text-sm text-muted">{t('coachSpace.firstClient.reviewText')}</p>
          </Card>
        ) : (<>
        <div className="flex gap-2" role="tablist" aria-label={t('coachSpace.tasksTitle')}>
          {(['open', 'snoozed', 'done'] as const).map((state) => (
            <button
              key={state}
              type="button"
              role="tab"
              aria-selected={view === state}
              onClick={() => setView(state)}
              className={`min-h-10 flex-1 whitespace-nowrap rounded-full border px-2 text-[13px] font-semibold ${view === state ? 'border-brand bg-brand text-white' : 'border-line bg-card'}`}
            >
              {t(`coachSpace.taskViews.${state}`)}{tasks.data ? <span className="ml-1 opacity-70">{groups[state].length}</span> : null}
            </button>
          ))}
        </div>

        {tasks.isLoading && <p className="text-muted">{t('common.loading')}</p>}
        {tasks.isError && !tasks.data && (
          <Card>
            <FormError message={t('errors.loadFailed')} />
            <Button variant="secondary" className="mt-3" onClick={() => void tasks.refetch()}>{t('common.retry')}</Button>
          </Card>
        )}
        {tasks.isError && tasks.data && <p role="status" className="text-sm text-muted">{t('coachSpace.offlineShowingSaved')}</p>}
        {tasks.data && groups[view].length === 0 && (
          <Card className="text-center">
            <p className="font-semibold">{t(`coachSpace.emptyTasks.${view}`)}</p>
          </Card>
        )}
        <ul className="flex flex-col gap-2">
          {groups[view].map((task) => <TaskItem key={task.id} task={task} />)}
        </ul>
        </>)}
        </div>
        </div>
      </div>
    </>
  )
}

function Stat({ value, label, to }: { value: number | null; label: string; to?: string }) {
  const body = (
    <>
      <span className="font-display block text-3xl leading-none text-white tabular-nums">{value ?? '–'}</span>
      <span className="mt-1.5 block text-xs leading-tight text-muted">{label}</span>
    </>
  )
  const className = 'relative block min-h-20 rounded-2xl bg-white/8 p-3 transition-colors hover:bg-white/12 active:bg-white/16'
  return to ? <Link to={to} className={className}>{body}</Link> : <div className={className}>{body}</div>
}

function TaskItem({ task }: { task: CoachTask }) {
  const { t, i18n } = useTranslation()
  const now = new Date()
  const action = useTaskAction()
  const [snoozing, setSnoozing] = useState(false)
  const text = taskText(task, t, i18n.language === 'en', now)
  const link = taskLink(task)
  const act = (body: Parameters<typeof action.mutate>[0]) => action.mutate(body, { onSuccess: () => setSnoozing(false) })
  return (
    <li className="app-card !p-4">
      <div className="flex items-start gap-3">
        <Link
          to={`/trener/klijenti/${task.client.id}`}
          className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand-dark"
          aria-label={task.client.name}
        >
          {initials(task.client.name)}
        </Link>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{task.client.name}</p>
          <p className="text-sm">{text.title}</p>
          {text.detail && <p className="mt-0.5 text-sm text-muted">{text.detail}</p>}
          {task.state === 'snoozed' && task.snoozed_until && (
            <p className="mt-0.5 text-xs text-muted">{t('coachSpace.snoozedUntil', { date: new Date(task.snoozed_until).toLocaleDateString(i18n.language, { weekday: 'short', day: 'numeric', month: 'short' }) })}</p>
          )}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Link to={link.to} className="app-button inline-flex min-h-10 items-center justify-center bg-brand-soft px-4 text-sm text-brand-dark">
          {link.kind === 'workout' ? t('coachSpace.review.open') : link.kind === 'week' ? t('coachSpace.week.open') : t('coachSpace.openClient')}
        </Link>
        {task.state !== 'done' ? (
          <>
            <Button size="sm" disabled={action.isPending} onClick={() => act({ id: task.id, action: 'done' })}>{t('coachSpace.markDone')}</Button>
            {!snoozing ? (
              <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => setSnoozing(true)}>{t('coachSpace.snooze')}</Button>
            ) : ([1, 3, 7] as const).map((days) => (
              <Button key={days} size="sm" variant="ghost" disabled={action.isPending} onClick={() => act({ id: task.id, action: 'snooze', days })}>
                {t('coachSpace.snoozeDays', { count: days })}
              </Button>
            ))}
          </>
        ) : (
          <Button size="sm" variant="ghost" disabled={action.isPending} onClick={() => act({ id: task.id, action: 'reopen' })}>{t('coachSpace.reopen')}</Button>
        )}
      </div>
      <FormError message={action.error ? errorMessage(action.error) : null} />
    </li>
  )
}

/** Athletes who found the coach in the directory and asked to work together. */
function ConnectionRequests() {
  const { t } = useTranslation()
  const requests = useCoachRequests()
  // `?? []`: an older server answered with a plain list; never break the overview over it.
  const items = requests.data?.pages.flatMap((page) => page?.results ?? []) ?? []
  if (!items.length) return null
  const total = requests.data?.pages[0]?.count ?? items.length
  return (
    <section aria-labelledby="requests-title" className="flex flex-col gap-2">
      <h2 id="requests-title" className="mt-1 text-lg font-bold tracking-tight">{t('coachSpace.directory.requestsTitle', { count: total })}</h2>
      <ul className="flex flex-col gap-2">
        {items.map((item) => <RequestItem key={item.id} item={item} />)}
      </ul>
      {requests.hasNextPage && (
        <Button variant="secondary" disabled={requests.isFetchingNextPage} onClick={() => void requests.fetchNextPage()}>
          {requests.isFetchingNextPage ? t('common.loading') : t('coachSpace.directory.moreRequests')}
        </Button>
      )}
    </section>
  )
}

function RequestItem({ item }: { item: ConnectionRequest }) {
  const { t, i18n } = useTranslation()
  const answer = useAnswerRequest()
  const shared = (['share_measurements', 'share_nutrition', 'share_readiness', 'coach_sets_nutrition'] as const)
    .filter((key) => item[key]).map((key) => t(`coachSpace.directory.consent_${key}`))
  return (
    <li className="app-card !p-4">
      <div className="flex items-start gap-3">
        <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand-dark" aria-hidden>
          {initials(item.client.name)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{item.client.name}</p>
          <p className="text-xs text-muted">{new Date(item.created_at).toLocaleDateString(i18n.language, { day: 'numeric', month: 'short' })}</p>
          {item.message && <p className="mt-2 whitespace-pre-wrap text-sm">{item.message}</p>}
          <p className="mt-2 text-xs text-muted">
            {shared.length ? t('coachSpace.directory.shares', { list: shared.join(', ') }) : t('coachSpace.directory.sharesWorkoutsOnly')}
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button size="sm" disabled={answer.isPending} onClick={() => answer.mutate({ id: item.id, answer: 'accept' })}>{t('coachSpace.directory.accept')}</Button>
        <Button size="sm" variant="ghost" disabled={answer.isPending}
          onClick={() => window.confirm(t('coachSpace.directory.declineConfirm', { name: item.client.name })) && answer.mutate({ id: item.id, answer: 'decline' })}>
          {t('coachSpace.directory.decline')}
        </Button>
      </div>
      <FormError message={answer.error ? errorMessage(answer.error) : null} />
    </li>
  )
}
