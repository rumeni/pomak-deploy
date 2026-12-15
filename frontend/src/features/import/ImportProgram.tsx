import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { Button, Card, Field, FormError } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { useAskBeforeBack } from '../../lib/backNavigation'
import { formatDecimal, parseDecimal } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import type { Weekday } from '../coach/plansApi'
import type { Exercise } from '../training/api'
import { newProgram, withNotes } from '../training/myProgram'
import { useProgramEditor } from '../training/useProgramEditor'
import { ChooseMatch } from './ChooseMatch'
import { loadMemory, nameKey, saveMemory } from './memory'
import { BottomSheet } from '../../components/BottomSheet'
import type { ReadExercise, ReadProgram } from './parseTraining'
import { buildProgram, type Difference, type PreviewWeek, type ProgramWarning } from './program'
import { ImportSummary, MatchRow } from './parts'
import { findExercises, readText } from './resolveTraining'
import { shorthandOf } from './shorthand'
import { catalog } from './words'

/**
 * A program written out week by week: every week as it will be trained, what changed against the
 * week before, and one save for all of it. An exercise is chosen once for every week.
 */
export function ProgramReview({ read: given, exercises, coach }: { read: ReadProgram; exercises: Exercise[]; coach: boolean }) {
  const { t } = useTranslation()
  const { me } = useAuth()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const ownerId = me?.id ?? ''
  const list = useMemo(() => catalog(exercises, shorthandOf), [exercises])
  const byId = useMemo(() => new Map(exercises.map((e) => [e.id, e])), [exercises])
  const found = useMemo(() => findExercises(given.workouts, list, byId, loadMemory(ownerId, 'training')), [given, list, byId, ownerId])
  const [picked, setPicked] = useState<Record<string, Exercise | null>>({})
  const [open, setOpen] = useState<string | null>(null)
  // The document as corrected on this screen: a number read wrong is fixed before saving.
  const [read, setRead] = useState(given)
  const [editing, setEditing] = useState<{ source: number; index: number; week: number; repeats: number | null } | null>(null)
  const [shown, setShown] = useState<number[]>([1])
  const [name, setName] = useState('')
  // The same workout keeps its ID, so a second try after a lost answer makes nothing twice.
  const [ids] = useState(() => new Map<string, string>())
  const [programId] = useState(uuid)
  const program = useProgramEditor()
  const allowLeaving = useAskBeforeBack(true, t('common.leaveUnsaved'))

  const entry = useMemo(() => new Map(found.map((f) => [f.key, f])), [found])
  const chosen = (key: string) => (key in picked ? picked[key] : entry.get(key)?.best ?? null)
  const confirmed = (key: string) => key in picked || entry.get(key)?.level === 'sure'
  const built = useMemo(() => buildProgram(read, {
    chosen: (key) => (key in picked ? picked[key] : entry.get(key)?.best ?? null),
    idFor: (key) => { if (!ids.has(key)) ids.set(key, uuid()); return ids.get(key)! },
    notes: { toFailure: t('importPlan.training.toFailureNote'), seconds: (n) => `${n} s`, ownWeek: (workout, week) => t('importPlan.program.ownWeek', { name: workout, week }) },
  }), [read, picked, entry, ids, t])
  const units = { kg: 'kg', toFailure: t('importPlan.training.toFailure'), sets: t('importPlan.training.sets') }
  const programName = name.trim() || t('importPlan.training.programDefault')
  const unsure = found.filter((f) => f.level !== 'sure')
  // A guess is never saved for every week unseen: each unsure name is confirmed, changed or left out.
  const waiting = unsure.filter((f) => !confirmed(f.key)).length
  const fix = (source: number, index: number, values: Partial<ReadExercise>) => setRead((old) => ({
    ...old, workouts: old.workouts.map((w, i) => (i !== source ? w : { ...w, exercises: w.exercises.map((e, j) => (j === index ? { ...e, ...values } : e)) })),
  }))
  const edited = editing ? read.workouts[editing.source]?.exercises[editing.index] : undefined
  const opened = open === null ? undefined : entry.get(open)
  const firstUse = (key: string) => read.workouts.flatMap((w) => w.exercises).find((e) => nameKey(e.name) === key)!

  const save = useMutation({
    networkMode: 'always',
    mutationFn: async (): Promise<string> => {
      const weeks = withNotes(built.weeks)
      if (coach) {
        // Made once: a late repeat of this request cannot write over what the coach changed since.
        await api.post('/coach/templates/?create_only=1', { id: programId, name: programName, notes: '', weeks: null, program_weeks: weeks, routines: built.routines })
        await qc.invalidateQueries({ queryKey: ['coach-templates'] })
        return `/trener/programi/sablon/${programId}`
      }
      const start = newProgram(programName, program.today)
      await api.put('/training/program/', { ...start, weeks, routines: built.routines, revision: program.isNew ? null : program.program?.revision ?? null })
      await qc.invalidateQueries({ queryKey: ['my-program'] })
      return '/trening/program'
    },
    onSuccess: async (to) => {
      saveMemory(ownerId, 'training', { names: Object.fromEntries(Object.entries(picked).flatMap(([key, e]) => (e ? [[key, e.id]] : []))), grams: {} })
      await qc.invalidateQueries({ queryKey: ['routines'] })
      allowLeaving()
      navigate(to, { replace: true })
    },
  })
  const submit = () => {
    if (save.isPending) return
    if (!coach && !program.isNew && program.program && !window.confirm(t('myProgram.replaceConfirm', { name: program.program.name }))) return
    save.mutate()
  }
  const toggle = (week: number) => setShown((old) => (old.includes(week) ? old.filter((w) => w !== week) : [...old, week]))

  return (
    <>
      <Card>
        <p className="text-sm font-semibold text-accent">{t('importPlan.program.kind')}</p>
        <p className="mt-1 text-2xl font-extrabold tabular-nums">
          {t('importPlan.program.weeks', { count: built.weeks.length })} · {t('importPlan.program.workouts', { count: built.workouts })}
        </p>
        <div className="mt-3"><Field label={t('importPlan.training.programName')} name="program-name" maxLength={100} placeholder={t('importPlan.training.programDefault')} value={name} onChange={(e) => setName(e.target.value)} /></div>
      </Card>
      <ImportSummary sure={found.filter((f) => confirmed(f.key)).length} total={found.length} text={t('importPlan.program.checkText')} />
      {unsure.length > 0 && (
        <Card title={t('importPlan.check')}>
          <ul className="-mx-4">
            {unsure.map((f) => (
              <MatchRow key={f.key} written={f.name} detail={f.times > 1 ? `×${f.times}` : readText(firstUse(f.key), units)} chosen={chosen(f.key)?.name ?? null} confirmed={confirmed(f.key)} leftText={t('importPlan.training.leftOut')} onChange={() => setOpen(f.key)} onConfirm={() => setPicked((old) => ({ ...old, [f.key]: chosen(f.key) }))} />
            ))}
          </ul>
        </Card>
      )}
      {built.warnings.length > 0 && (
        <Card title={t('importPlan.program.warnings')}>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">{built.warnings.map((w, i) => <li key={i}>{warningText(t, w)}</li>)}</ul>
        </Card>
      )}
      <ol className="flex flex-col gap-3" aria-label={t('importPlan.program.kind')}>
        {built.preview.map((week) => (
          <WeekCard key={week.number} week={week} open={shown.includes(week.number)} onToggle={() => toggle(week.number)}
            isExercise={(written) => entry.has(nameKey(written))} nameOf={(written) => chosen(nameKey(written))?.name ?? written} unsure={(written) => entry.has(nameKey(written)) && !confirmed(nameKey(written))}
            onExercise={(source, index) => setEditing({ source, index, week: week.number, repeats: week.repeats })} units={units} />
        ))}
      </ol>
      <FormError message={save.isError ? errorMessage(save.error) : null} />
      <p className="text-center text-sm text-muted">{t('importPlan.program.later')}</p>
      {waiting > 0 && <p role="status" className="text-center text-sm font-semibold text-accent">{t('importPlan.program.confirmFirst', { count: waiting })}</p>}
      <Button disabled={!built.workouts || waiting > 0 || save.isPending || (!coach && !program.program)} onClick={submit}>
        {save.isPending ? t('common.saving') : t('importPlan.program.save', { count: built.weeks.length })}
      </Button>
      {editing && edited && (
        <ExerciseValues
          exercise={edited} name={chosen(nameKey(edited.name))?.name ?? edited.name} week={editing.week} repeats={editing.repeats}
          onSave={(values) => { fix(editing.source, editing.index, values); setEditing(null) }}
          onChooseExercise={entry.has(nameKey(edited.name)) ? () => { setEditing(null); setOpen(nameKey(edited.name)) } : undefined}
          onClose={() => setEditing(null)}
        />
      )}
      {opened && (
        <ChooseMatch written={opened.name} options={opened.options} chosen={chosen(opened.key)} list={list} leaveLabel={t('importPlan.training.leaveOut')}
          onPick={(exercise) => { setPicked((old) => ({ ...old, [opened.key]: exercise })); setOpen(null) }} onClose={() => setOpen(null)} />
      )}
    </>
  )
}

type T = ReturnType<typeof useTranslation>['t']

function warningText(t: T, w: ProgramWarning): string {
  return w.kind === 'lost' ? t(`importPlan.program.lost.${w.what}`, w) : t(`importPlan.program.warning.${w.kind}`, w)
}

// Blank is intentionally unset; malformed nonempty text must fail validation, not clear a value.
const toNumber = (text: string): number | null => {
  if (text.trim() === '') return null
  return parseDecimal(text) ?? Number.NaN
}
const shown = (value: number | null) => (value === null ? '' : formatDecimal(value))

/** The numbers of one exercise in one week, as read: fixed here before the program is saved. */
function ExerciseValues({ exercise, name, week, repeats, onSave, onChooseExercise, onClose }: {
  exercise: ReadExercise
  name: string
  week: number
  repeats: number | null
  onSave: (values: Partial<ReadExercise>) => void
  onChooseExercise?: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const timed = exercise.seconds !== null && exercise.reps === null
  const [values, setValues] = useState({
    sets: shown(exercise.sets), low: shown(exercise.reps?.[0] ?? null), high: shown(exercise.reps?.[1] ?? null),
    seconds: shown(exercise.seconds), kg: shown(exercise.weight), rpe: shown(exercise.rpe),
  })
  const [invalid, setInvalid] = useState(false)
  const field = (key: keyof typeof values, label: string) => (
    <Field label={label} name={`value-${key}`} inputMode="decimal" value={values[key]} onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))} />
  )
  const submit = () => {
    const [sets, low, high, seconds, kg, rpe] = [values.sets, values.low, values.high, values.seconds, values.kg, values.rpe].map(toNumber)
    const whole = (n: number | null, max: number) => n === null || (Number.isInteger(n) && n > 0 && n <= max)
    // Match RoutineSetSerializer and the app's 20-set limit.
    const fine = whole(sets, 20) && whole(low, 1000) && whole(high, 1000) && whole(seconds, 86_400)
      && (kg === null || (kg >= 0 && kg <= 1000))
      && (rpe === null || (rpe >= 1 && rpe <= 10 && Number.isInteger(rpe * 2)))
    if (!fine) return setInvalid(true)
    const reps: [number, number] | null = timed || (low === null && high === null) ? null : [Math.min(low ?? high!, high ?? low!), Math.max(low ?? high!, high ?? low!)]
    onSave({ sets, reps, seconds: timed ? seconds : exercise.seconds, weight: kg, rpe })
  }
  return (
    <BottomSheet label={name} kicker={t('importPlan.program.week', { number: week })} title={name} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-3 pb-2">
        {repeats !== null && <p className="text-sm text-muted">{t('importPlan.program.editRepeat', { of: repeats })}</p>}
        <div className="grid grid-cols-2 gap-3">
          {field('sets', t('importPlan.program.value.sets'))}
          {timed ? field('seconds', t('importPlan.program.value.seconds')) : <>{field('low', t('importPlan.program.value.repsFrom'))}{field('high', t('importPlan.program.value.repsTo'))}</>}
          {field('kg', t('importPlan.program.value.kg'))}
          {field('rpe', 'RPE')}
        </div>
        <FormError message={invalid ? t('importPlan.program.value.invalid') : null} />
        <Button onClick={submit}>{t('common.save')}</Button>
        {onChooseExercise && <Button variant="secondary" onClick={onChooseExercise}>{t('importPlan.program.otherExercise')}</Button>}
      </div>
    </BottomSheet>
  )
}

const signed = (n: number) => `${n > 0 ? '+' : '−'}${formatDecimal(Math.abs(n))}`

function differenceText(t: T, d: Difference): string {
  if (d.field === 'note') return d.text
  if (d.field === 'added') return t('importPlan.program.added')
  if (d.field === 'removed') return d.name
  return t(`importPlan.program.by.${d.field}`, { by: signed(d.by) })
}

function WeekCard({ week, open, onToggle, isExercise, nameOf, unsure, onExercise, units }: {
  week: PreviewWeek
  /** A line of the document that is an exercise, not a note. */
  isExercise: (written: string) => boolean
  open: boolean
  onToggle: () => void
  nameOf: (written: string) => string
  unsure: (written: string) => boolean
  /** The exercise at `index` of what was read as workout `source`. */
  onExercise: (source: number, index: number) => void
  units: { kg: string; toFailure: string; sets: string }
}) {
  const { t } = useTranslation()
  const changed = week.workouts.reduce((n, w) => n + w.exercises.filter((e) => !e.left && e.differences.length).length + w.changedNotes.length, 0)
  const summary = week.repeats !== null ? t('importPlan.program.repeats', { of: week.repeats })
    : week.number === 1 ? t('importPlan.program.first')
      : !week.workouts.length ? t('importPlan.program.empty')
        : changed ? t('importPlan.program.changed', { count: changed }) : t('importPlan.program.same')
  return (
    <li className="rounded-2xl bg-card ring-1 ring-line">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-14 w-full items-center gap-3 rounded-2xl px-4 py-3 text-left active:bg-brand-soft">
        <span className="min-w-0 flex-1">
          <span className="block font-bold">{t('importPlan.program.week', { number: week.number })}</span>
          <span className="block text-sm text-muted [overflow-wrap:anywhere]">{[summary, ...week.notes].join(' · ')}</span>
        </span>
        <span aria-hidden className={`shrink-0 text-muted transition-transform ${open ? 'rotate-180' : ''}`}>▾</span>
      </button>
      {open && (
        <div className="flex flex-col gap-3 border-t border-line px-4 py-3">
          {week.workouts.map((workout, i) => (
            <section key={i}>
              <h3 className="flex flex-wrap items-baseline justify-between gap-x-3 font-semibold">
                <span className="[overflow-wrap:anywhere]">{workout.name}</span>
                <span className="text-sm font-normal text-muted">{t(`mySchedule.dayAria.${workout.weekday as Weekday}`)}</span>
              </h3>
              {workout.own && <p className="text-sm font-medium text-accent">{t('importPlan.program.own')}</p>}
              {workout.notes.map((note, n) => (
                <p key={n} className={`mt-1 text-sm [overflow-wrap:anywhere] ${workout.changedNotes.includes(note) ? 'rounded-lg bg-brand-soft px-2 py-1 font-medium text-ink' : 'text-muted'}`}>{note}</p>
              ))}
              <ul className="mt-1">
                {workout.exercises.map((e, j) => isExercise(e.name) && (
                  <li key={j}>
                    <button type="button" onClick={() => onExercise(workout.source, j)} className="flex min-h-11 w-full flex-col rounded-lg py-1 text-left text-sm active:bg-brand-soft">
                      <span className="flex w-full items-baseline justify-between gap-3">
                        <span className={`min-w-0 flex-1 [overflow-wrap:anywhere] ${e.left ? 'text-muted line-through' : 'font-medium'}`}>
                          {e.left ? e.name : nameOf(e.name)}{unsure(e.name) && <span className="ml-1 font-bold text-accent" title={t('importPlan.check')}>?</span>}
                        </span>
                        <span className="shrink-0 text-muted tabular-nums">{readText(e.read, units)}</span>
                      </span>
                      {!e.left && (e.differences.length > 0 || e.notes.length > 0) && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {e.differences.map((d, k) => (
                            <span key={k} className={`rounded-full px-2 py-0.5 text-xs font-semibold ${d.field === 'note' ? 'bg-surface text-ink ring-1 ring-line' : 'bg-brand-soft text-ink'}`}>{differenceText(t, d)}</span>
                          ))}
                          {e.notes.filter((n) => !e.differences.some((d) => d.field === 'note' && d.text === n)).map((n, k) => (
                            <span key={`n${k}`} className="rounded-full bg-surface px-2 py-0.5 text-xs text-muted ring-1 ring-line">{n}</span>
                          ))}
                        </span>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
              {workout.removed.length > 0 && <p className="text-sm text-muted">{t('importPlan.program.removed', { names: workout.removed.join(', ') })}</p>}
            </section>
          ))}
        </div>
      )}
    </li>
  )
}
