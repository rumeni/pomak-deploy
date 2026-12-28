import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Card, Field, FormError, SelectField } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { addDays, getFormatLocale, toISODate } from '../../lib/format'
import { saveFile } from '../../lib/saveFile'
import { isCollaborationChanged } from './access'
import type { Connection } from './api'
import {
  EXPORT_KINDS, fetchClientFile, INTAKE_TEXTS, useBoardClient, useClientExercises, useClientIntake, useSetCheckinDay, type ExportKind, type Intake,
} from './deskApi'
import { useClientGuard } from './guard'
import { WEEKDAYS } from './plansApi'

/** The day of the week the check-in is expected on; none by default. */
export function CheckinDay({ connection }: { connection: Connection }) {
  const { t } = useTranslation()
  const board = useBoardClient(connection.id)
  const save = useSetCheckinDay(connection.client.id)
  const current = board?.checkin?.weekday ?? null
  return (
    <Card title={t('desk.checkin.title')}>
      <p className="mb-3 text-sm text-muted">{t('desk.checkin.hint')}</p>
      <SelectField label={t('desk.checkin.day')} name="checkin-day" disabled={!board || save.isPending}
        value={(save.isPending ? save.variables?.weekday : current) ?? ''}
        onChange={(e) => save.mutate({ connection_id: connection.id, weekday: e.target.value === '' ? null : Number(e.target.value) })}>
        <option value="">{t('desk.checkin.noDay')}</option>
        {WEEKDAYS.map((d) => <option key={d} value={d}>{t(`desk.weekday.${d}`)}</option>)}
      </SelectField>
      <FormError message={isCollaborationChanged(save.error) ? t('coachSpace.collaborationChanged') : save.error ? errorMessage(save.error) : null} />
    </Card>
  )
}

/** What the client wrote for this coach at the start (only while the collaboration lasts). */
export function IntakeCard({ clientId }: { clientId: string }) {
  const { t } = useTranslation()
  const query = useClientIntake(clientId)
  const guard = useClientGuard(clientId, query, { key: ['coach-client-intake', clientId], redact: (d) => ({ ...d, intake: null }) })
  if (guard.state === 'revoked') return null
  const intake = guard.state === 'stale' ? null : query.data?.intake
  return (
    <Card title={t('desk.intake.title')}>
      {(query.isLoading || guard.state === 'stale') && <p className="text-muted">{t('common.loading')}</p>}
      {query.isError && !query.data && <FormError message={t('errors.loadFailed')} />}
      {guard.state === 'ok' && query.data && !intake && <p className="text-sm text-muted">{t('desk.intake.none')}</p>}
      {intake && <IntakeAnswersList intake={intake} />}
    </Card>
  )
}

function IntakeAnswersList({ intake }: { intake: Intake }) {
  const { t } = useTranslation()
  const rows: [string, string][] = [
    ...INTAKE_TEXTS.map((f): [string, string] => [t(`desk.intake.short.${f}`), intake[f]]),
    [t('desk.intake.short.days_per_week'), intake.days_per_week ? t('desk.intake.days', { count: intake.days_per_week }) : ''],
    [t('desk.intake.short.place'), intake.place ? t(`desk.intake.place.${intake.place}`) : ''],
  ]
  return (
    <>
      <dl className="flex flex-col gap-2 text-sm">
        {rows.filter(([, value]) => value).map(([label, value]) => (
          <div key={label}><dt className="text-xs font-semibold text-muted">{label}</dt><dd className="whitespace-pre-wrap break-words">{value}</dd></div>
        ))}
      </dl>
      <p className="mt-3 text-xs text-muted">
        {t('desk.intake.updated', { date: new Date(intake.updated_at).toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) })}
      </p>
    </>
  )
}

/** CSV files with what the coach can already see on the screens, under the same consents. */
export function ExportCard({ clientId }: { clientId: string }) {
  const { t } = useTranslation()
  const today = toISODate(new Date())
  const [kind, setKind] = useState<ExportKind>('report')
  const [from, setFrom] = useState(() => addDays(today, -29))
  const [to, setTo] = useState(today)
  const [exercise, setExercise] = useState('')
  const [state, setState] = useState<{ busy: boolean; error: string | null }>({ busy: false, error: null })
  const exercises = useClientExercises(clientId)
  const list = exercises.data?.exercises ?? []
  const ready = (kind === 'packages' || (!!from && !!to && from <= to)) && (kind !== 'exercise' || !!exercise)
  const download = async () => {
    setState({ busy: true, error: null })
    try {
      const file = await fetchClientFile(clientId, { kind, ...(kind === 'packages' ? {} : { from, to }), ...(kind === 'exercise' ? { exercise_id: exercise } : {}) })
      // The client's name is never in the file name: it stays in download lists.
      await saveFile(file, `pomak-${kind}-${today}.csv`, t(`desk.export.kind.${kind}`))
      setState({ busy: false, error: null })
    } catch (error) {
      setState({ busy: false, error: errorMessage(error) })
    }
  }
  return (
    <Card title={t('desk.export.title')}>
      <p className="mb-3 text-sm text-muted">{t('desk.export.hint')}</p>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void download() }}>
        <SelectField label={t('desk.export.what')} name="export-kind" value={kind} onChange={(e) => setKind(e.target.value as ExportKind)}>
          {EXPORT_KINDS.map((k) => <option key={k} value={k}>{t(`desk.export.kind.${k}`)}</option>)}
        </SelectField>
        {kind === 'exercise' && (
          <SelectField label={t('desk.export.exercise')} name="export-exercise" value={exercise} onChange={(e) => setExercise(e.target.value)}>
            <option value="">{t(list.length || exercises.isLoading ? 'desk.export.chooseExercise' : 'desk.exercises.none')}</option>
            {list.map(({ exercise: x }) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </SelectField>
        )}
        {kind !== 'packages' && (
          <div className="grid grid-cols-2 gap-2">
            <Field label={t('desk.export.from')} name="export-from" type="date" max={to} value={from} onChange={(e) => setFrom(e.target.value)} />
            <Field label={t('desk.export.to')} name="export-to" type="date" min={from} max={today} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        )}
        <FormError message={state.error} />
        <Button variant="secondary" disabled={!ready || state.busy}>{t(state.busy ? 'desk.export.preparing' : 'desk.export.download')}</Button>
      </form>
    </Card>
  )
}
