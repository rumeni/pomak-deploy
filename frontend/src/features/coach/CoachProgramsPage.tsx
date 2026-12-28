import { RoutineFeedback } from '../training/RoutineFeedback'
import { useCallback, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { HubLink } from '../../components/HubLink'
import { Button, Card, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useLongPress } from '../../lib/useLongPress'
import { uuid } from '../../lib/uuid'
import { useDeleteRoutine, useRestoreRoutine, useRoutines } from '../training/api'
import { IMPORT_ICON } from '../import/icon'
import { MoreButton } from '../training/MoreButton'
import { WorkoutOptions } from '../training/WorkoutOptions'
import { useArchiveTemplate, useCopyTemplate, useRestoreTemplate, useTemplates } from './plansApi'
import { CoachHeader } from './SpaceSwitch'

/** A program or a workout the coach holds (or just deleted). */
interface Item { kind: 'program' | 'workout'; id: string; name: string }

/**
 * Programs (templates: routines on weekdays, assigned to clients) and the coach's routines,
 * edited in the same routine editor as everywhere else.
 */
export function CoachProgramsPage() {
  const { t } = useTranslation()
  const templates = useTemplates()
  const routines = useRoutines()
  const from = { from: '/trener/programi' }
  const [options, setOptions] = useState<Item | null>(null)
  const [deleted, setDeleted] = useState<Item | null>(null)
  const removeProgram = useArchiveTemplate()
  const removeWorkout = useDeleteRoutine()
  const restoreProgram = useRestoreTemplate()
  const restoreWorkout = useRestoreRoutine()
  const forget = useCallback(() => setDeleted(null), [])
  const remove = options?.kind === 'program' ? removeProgram : removeWorkout
  const restore = deleted?.kind === 'program' ? restoreProgram : restoreWorkout
  const hold = (item: Item) => { removeProgram.reset(); removeWorkout.reset(); setOptions(item) }
  return (
    <>
      <CoachHeader title={t('coachSpace.programs.title')} />
      <div className="flex flex-col gap-3 px-4 pb-8">
        <RoutineFeedback scope="/trener/programi" />
        <p className="text-sm text-muted">{t('coachSpace.programs.libraryHint')}</p>
        <HubLink to="/trener/programi/unos" icon={IMPORT_ICON} title={t('importPlan.training.title')} text={t('importPlan.files')} accent />
        <section className="flex flex-col gap-2" aria-labelledby="templates-title">
          <div className="flex items-center justify-between gap-2">
            <h2 id="templates-title" className="text-lg font-bold">{t('coachSpace.templates.title')}</h2>
            <Link to="/trener/programi/sablon/novi" className="app-button inline-flex min-h-10 items-center bg-brand px-4 text-sm text-white">
              {t('coachSpace.templates.new')}
            </Link>
          </div>
          <p className="text-sm text-muted">{t('coachSpace.templates.explanation')}</p>
          {templates.isLoading && <p className="text-muted">{t('common.loading')}</p>}
          {templates.isError && !templates.data && (
            <Card>
              <FormError message={t('errors.loadFailed')} />
              <Button variant="secondary" className="mt-3" onClick={() => void templates.refetch()}>{t('common.retry')}</Button>
            </Card>
          )}
          {templates.data?.length === 0 && <Card className="text-center"><p className="text-muted">{t('coachSpace.templates.empty')}</p></Card>}
          <ul className="flex flex-col gap-2">
            {templates.data?.map((template) => (
              <li key={template.id} className="app-card !p-4">
                <div className="flex items-start gap-1">
                  <HoldLink to={`/trener/programi/sablon/${template.id}`} onHold={() => hold({ kind: 'program', id: template.id, name: template.name })}>
                    <span className="block font-semibold">{template.name}</span>
                    <span className="block text-xs text-muted">
                      {t('coachSpace.templates.weeks', { count: template.program_weeks.length })}
                      {!template.weeks && ` · ${t('coachSpace.templates.lastRepeats')}`}
                    </span>
                    <span className="mt-1 block text-sm text-muted">
                      {template.days.filter((d) => !d.routine.archived).map((d) => `${t(`coachSpace.weekdayShort.${d.weekday}`)}: ${d.routine.name}`).join(' · ')}
                    </span>
                  </HoldLink>
                  <MoreButton name={template.name} onClick={() => hold({ kind: 'program', id: template.id, name: template.name })} />
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Link to={`/trener/programi/dodela?sablon=${template.id}`} className="app-button inline-flex min-h-10 items-center bg-brand-soft px-4 text-sm text-brand-dark">
                    {t('coachSpace.templates.assign')}
                  </Link>
                  <CopyButton id={template.id} name={template.name} />
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-4 flex flex-col gap-2" aria-labelledby="routines-title">
          <div className="flex items-center justify-between gap-2">
            <h2 id="routines-title" className="text-lg font-bold">{t('coachSpace.programs.routines')}</h2>
            <Link to="/trening/rutine/nova" state={from} className="app-button inline-flex min-h-10 items-center bg-brand-soft px-4 text-sm text-brand-dark">
              {t('coachSpace.programs.new')}
            </Link>
          </div>
          <p className="text-sm text-muted">{t('coachSpace.programs.explanation')}</p>
          {routines.isLoading && <p className="text-muted">{t('common.loading')}</p>}
          {routines.isError && !routines.data && (
            <Card>
              <FormError message={t('errors.loadFailed')} />
              <Button variant="secondary" className="mt-3" onClick={() => void routines.refetch()}>{t('common.retry')}</Button>
            </Card>
          )}
          {routines.data?.length === 0 && <Card className="text-center"><p className="text-muted">{t('coachSpace.programs.empty')}</p></Card>}
          <ul className="flex flex-col gap-2">
            {routines.data?.map((routine) => {
              const custom = routine.exercises.some((item) => item.exercise.is_custom)
              return (
                <li key={routine.id} className="app-card flex items-center gap-1 !p-4">
                  <HoldLink to={`/trening/rutine/${routine.id}`} state={from} onHold={() => hold({ kind: 'workout', id: routine.id, name: routine.name })}>
                    <span className="block min-w-0">
                      <span className="block truncate font-semibold">{routine.name}</span>
                      <span className="block text-xs text-muted">
                        {t('coachSpace.programs.exercises', { count: routine.exercises.length })}
                        {custom ? ` · ${t('coachSpace.programs.customWarning')}` : ''}
                      </span>
                    </span>
                  </HoldLink>
                  <MoreButton name={routine.name} onClick={() => hold({ kind: 'workout', id: routine.id, name: routine.name })} />
                </li>
              )
            })}
          </ul>
          {!!routines.data?.length && <p className="hidden text-center text-sm text-muted [@media(pointer:coarse)]:block">{t('coachSpace.programs.holdHint')}</p>}
        </section>
      </div>

      {options && (
        <WorkoutOptions
          title={options.name} from="/trener/programi"
          editTo={options.kind === 'program' ? `/trener/programi/sablon/${options.id}` : `/trening/rutine/${options.id}`}
          editLabel={options.kind === 'program' ? t('coachSpace.templates.editTitle') : undefined}
          also={options.kind === 'program' ? { label: t('coachSpace.templates.assign'), to: `/trener/programi/dodela?sablon=${options.id}` } : undefined}
          removeLabel={t(options.kind === 'program' ? 'coachSpace.templates.delete' : 'routine.delete')}
          busy={remove.isPending} error={remove.isError ? errorMessage(remove.error) : null} onClose={() => setOptions(null)}
          onRemove={() => remove.mutate(options.id, { onSuccess: () => { restoreProgram.reset(); restoreWorkout.reset(); setDeleted(options); setOptions(null) } })}
        />
      )}
      {deleted && (
        <ActionFeedback
          floating kind={restore.isError ? 'error' : 'info'} detail={deleted.name} onDismiss={forget}
          message={restore.isError ? errorMessage(restore.error) : t(deleted.kind === 'program' ? 'coachSpace.templates.deleted' : 'workoutOptions.deleted')}
          action={{ label: t('workoutOptions.undo'), disabled: restore.isPending, onClick: () => restore.mutate(deleted.id, { onSuccess: forget }) }}
        />
      )}
    </>
  )
}

/** A copy to change freely; clients on the original program are not touched. */
function CopyButton({ id, name }: { id: string; name: string }) {
  const { t } = useTranslation()
  const copy = useCopyTemplate()
  const [copyId, setCopyId] = useState(() => uuid())
  return (
    <>
      <Button size="sm" variant="ghost" disabled={copy.isPending} aria-label={t('desk.copyProgramOf', { name })}
        onClick={() => copy.mutate({ source: id, id: copyId, name: t('desk.copyName', { name }).slice(0, 80) }, { onSuccess: () => setCopyId(uuid()) })}>
        {t('desk.copyProgram')}
      </Button>
      <FormError message={copy.error ? errorMessage(copy.error) : null} />
    </>
  )
}

/** Opens on a tap; held (or right-clicked), it offers what else can be done. */
function HoldLink({ to, state, onHold, children }: { to: string; state?: unknown; onHold: () => void; children: ReactNode }) {
  const hold = useLongPress(onHold)
  return <Link to={to} state={state} draggable={false} {...hold} className="block min-h-11 min-w-0 flex-1 rounded-xl active:bg-brand-soft">{children}</Link>
}
