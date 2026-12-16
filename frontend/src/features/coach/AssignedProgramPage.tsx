import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useParams } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { useBackTo } from '../../lib/backNavigation'
import { formatDecimal } from '../../lib/format'
import { useRoutines, type Routine } from '../training/api'
import { useStartWorkout } from '../workout/useStartWorkout'
import { bothSides } from '../training/labels'
import { useClientGuard } from './guard'
import { planDate } from './plans'
import { useClientAssignedWeek, useClientPlan, useMyAssignedWeek, useMyPlan, WEEKDAYS, type AssignedWeek, type PlanRoutine, type PlanSet, type PlanVersion } from './plansApi'

const BASE = '/trening/od-trenera'

export function AssignedProgramPage() {
  const { version = '', week: raw } = useParams()
  const query = useMyPlan(true, true)
  const selected = query.data?.versions.find((v) => v.id === version)
  const week = Number(raw)
  const validWeek = !!selected && Number.isInteger(week) && week >= 1 && week <= (selected.program_weeks?.length ?? 1)
  const details = useMyAssignedWeek(version, week, validWeek && !query.isError)
  return <ProgramView base={BASE} versions={query.data?.versions ?? []} selected={selected} versionId={version}
    rawWeek={raw} details={details.data} loading={query.isLoading || (validWeek && details.isLoading)}
    error={query.isError || details.isError} retry={() => { void query.refetch(); if (validWeek) void details.refetch() }} athlete />
}

export function CoachAssignedProgramPage() {
  const { id = '', version = '', week: raw } = useParams()
  const query = useClientPlan(id)
  const guard = useClientGuard(id, query)
  const selected = query.data?.plan?.versions.find((v) => v.id === version)
  const week = Number(raw)
  const validWeek = !!selected && Number.isInteger(week) && week >= 1 && week <= (selected.program_weeks?.length ?? 1)
  const details = useClientAssignedWeek(id, version, week, validWeek && guard.state === 'ok' && !query.isError)
  const detailGuard = useClientGuard(id, details)
  const allowed = guard.state === 'ok' && (!raw || detailGuard.state === 'ok')
  const revoked = guard.state === 'revoked' || detailGuard.state === 'revoked'
  return <ProgramView base={`/trener/klijenti/${id}/program`} parent={`/trener/klijenti/${id}?tab=plan`}
    versions={[]} selected={allowed ? selected : undefined} versionId={version} rawWeek={raw}
    details={allowed ? details.data : undefined}
    loading={!revoked && (query.isLoading || guard.state === 'stale' || detailGuard.state === 'stale' || (validWeek && details.isLoading))}
    error={query.isError || details.isError || revoked} retry={() => { void query.refetch(); if (validWeek) void details.refetch() }} athlete={false} />
}

function ProgramView({ base, parent = '/trening', versions, selected, versionId, rawWeek, details, loading, error, retry, athlete }: {
  base: string; parent?: string; versions: PlanVersion[]; selected?: PlanVersion; versionId: string; rawWeek?: string
  details?: AssignedWeek; loading: boolean; error: boolean; retry: () => void; athlete: boolean
}) {
  const { t } = useTranslation()
  const back = useBackTo(rawWeek ? `${base}/${versionId}` : versionId && athlete ? base : parent)
  const week = Number(rawWeek)
  const available = versions.filter((v) => v.state !== 'past')
  const weeks = selected?.program_weeks ?? (selected ? [selected.days.flatMap((d) => d.routine ? [{ weekday: d.weekday, name: d.routine.name }] : [])] : [])
  const current = !!selected && selected.state === 'current' && week === (selected.week ?? 1)
  return (
    <div className="min-h-full pb-12">
      <ScreenHeader title={rawWeek && selected ? t('myProgram.week', { week }) : selected?.name ?? t('trainingHub.assignedProgram')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        {loading ? <LoadingScreen /> : error ? <><FormError message={t('errors.loadFailed')} /><Button variant="secondary" onClick={retry}>{t('common.retry')}</Button></>
          : !versionId ? available.length ? available.map((v) => <Link key={v.id} to={`${base}/${v.id}`} className="app-card block min-h-12">
            <p className="text-xs text-muted">{t(`coachSpace.plan.${v.state}`)}</p><p className="font-bold">{v.name} ›</p>
            <p className="text-sm text-muted">{dateLabel(v, t)}</p>
          </Link>) : <p className="text-muted">{t('coachSpace.plan.none')}</p>
          : !selected ? <p className="text-muted">{t('coachSpace.plan.none')}</p>
          : <>
            <p className="text-sm text-muted">{selected.name} · {dateLabel(selected, t)}</p>
            {!rawWeek ? <>
              {athlete && <p className="text-sm text-muted">{t('trainingHub.assignedReadOnly')}</p>}
              {weeks.map((days, i) => <Link key={i} to={`${base}/${selected.id}/nedelja/${i + 1}`} className="app-card block min-h-12">
                <p className="font-semibold">{t('myProgram.week', { week: i + 1 })} ›</p>
                <p className="text-sm text-muted">{days.length ? days.map((d) => d.name).join(' · ') : t('coachSpace.templates.rest')}</p>
              </Link>)}
            </> : details ? <>
              {athlete && !current && <p className="text-sm text-muted">{t('trainingHub.assignedPreview')}</p>}
              {WEEKDAYS.map((weekday) => {
                const day = details.days.find((d) => d.weekday === weekday)
                return <Card key={weekday}>
                  <p className="text-xs font-semibold text-muted">{t(`mySchedule.dayAria.${weekday}`)}</p>
                  {day?.routine ? <WorkoutPreview routine={day.routine} canStart={athlete && current} />
                    : <p className="mt-1 text-sm text-muted">{day ? t('coachSpace.plan.routineGone') : t('coachSpace.templates.rest')}</p>}
                </Card>
              })}
            </> : <p className="text-muted">{t('coachSpace.plan.none')}</p>}
          </>}
      </div>
    </div>
  )
}

function dateLabel(v: PlanVersion, t: ReturnType<typeof useTranslation>['t']) {
  return v.valid_until ? t('coachSpace.plan.range', { from: planDate(v.valid_from), until: planDate(v.valid_until) })
    : t('coachSpace.plan.from', { from: planDate(v.valid_from) })
}

function setLabel(s: PlanSet, e: PlanRoutine['exercises'][number], t: ReturnType<typeof useTranslation>['t']) {
  const min = s.reps_min ?? s.reps_max
  const reps = min == null ? null : s.reps_max != null && s.reps_max !== min ? `${min}–${s.reps_max}` : String(min)
  const kg = e.load_mode === 'per_side' ? t('trainingHub.assignedKgPerSide') : 'kg'
  return [reps == null ? null : `${bothSides(reps, e)} ${t('myProgram.unitReps')}`, s.weight_kg == null ? null : `${formatDecimal(Number(s.weight_kg))} ${kg}`,
    s.duration_seconds == null ? null : `${bothSides(String(s.duration_seconds), e)} s`, s.distance_m == null ? null : `${s.distance_m} m`,
    s.rpe == null ? null : `RPE ${formatDecimal(Number(s.rpe))}`].filter(Boolean).join(' · ')
}

function WorkoutPreview({ routine, canStart }: { routine: PlanRoutine; canStart: boolean }) {
  const { t, i18n } = useTranslation()
  return <details className="mt-1">
    <summary className="min-h-11 cursor-pointer py-2 font-semibold">{routine.name} <span className="text-xs font-normal text-muted">· {t('training.exercises', { count: routine.exercises.length })}</span></summary>
    {routine.notes && <p className="whitespace-pre-line text-sm text-muted">{routine.notes}</p>}
    <ul className="divide-y divide-line">
      {routine.exercises.map((e, i) => <li key={i} className="py-3">
        <p className="font-semibold">{i18n.language === 'en' && e.name_en ? e.name_en : e.name}</p>
        {e.notes && <p className="whitespace-pre-line text-sm text-muted">{e.notes}</p>}
        {(e.load_mode == null || e.unilateral == null) && <p className="text-xs text-muted">{t('trainingHub.assignedUnitsUnknown')}</p>}
        <ul className="mt-1 space-y-1 text-sm tabular-nums">
          {e.sets.map((s, j) => <li key={j}>{j + 1}. {s.set_type === 'warmup' ? `${t('routine.warmupShort')} · ` : ''}{setLabel(s, e, t) || '—'}</li>)}
        </ul>
      </li>)}
    </ul>
    {canStart && <AthleteStart prescription={routine} />}
  </details>
}

/** Keep exercise metadata from the client's copy, but train the exact frozen prescription. */
function assignedRoutine(source: Routine | undefined, prescription: PlanRoutine): Routine | null {
  if (!source || source.id !== prescription.id || !prescription.exercises.length ||
      source.exercises.length !== prescription.exercises.length ||
      prescription.exercises.some((e, i) => source.exercises[i].exercise.id !== e.exercise_id ||
        source.exercises[i].exercise.measurement !== e.measurement ||
        (e.load_mode != null && source.exercises[i].exercise.load_mode !== e.load_mode) ||
        (e.unilateral != null && !!source.exercises[i].exercise.unilateral !== e.unilateral))) return null
  // A legacy snapshot never recorded the original load mode. Do not guess the units.
  if (needsLoadMode(prescription)) return null
  return { ...source, name: prescription.name, notes: prescription.notes ?? source.notes,
    exercises: prescription.exercises.map((e, i) => ({ ...source.exercises[i], rest_seconds: e.rest_seconds,
      notes: e.notes, superset: e.superset ?? null, sets: e.sets })) }
}

function needsLoadMode(prescription: PlanRoutine) {
  return prescription.exercises.some((e) => e.load_mode == null && e.sets.some((s) => s.weight_kg != null && Number(s.weight_kg) !== 0))
}

function AthleteStart({ prescription }: { prescription: PlanRoutine }) {
  const { t } = useTranslation()
  const routines = useRoutines()
  const start = useStartWorkout()
  const [starting, setStarting] = useState(false)
  const routine = assignedRoutine(routines.data?.find((r) => r.id === prescription.id), prescription)
  if (routines.isLoading) return <p className="text-sm text-muted">{t('common.loading')}</p>
  if (needsLoadMode(prescription)) return <p className="text-sm text-muted">{t('trainingHub.assignedLegacyPreview')}</p>
  if (!routine || routines.isError) return <p className="text-sm text-muted">{t('trainingHub.assignedUnavailable')}</p>
  return <Button className="mt-3 w-full" disabled={starting} onClick={async () => {
    setStarting(true)
    try { await start(routine, { planFirst: true }) } finally { setStarting(false) }
  }}>{t('myProgram.startWorkout')}</Button>
}
