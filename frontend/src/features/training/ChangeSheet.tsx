import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, ChoiceCards, FormError, SelectField } from '../../components/ui'
import { formatDecimal, parseDecimal } from '../../lib/format'
import type { Routine } from './api'
import { CHANGE_LIMITS, describeSets, placesIn, routineInWeek, SCOPES, setChange, STEPS, weekExercises, type ChangeScope, type Field, type MyProgram, type ProgramChange } from './myProgram'

const ALL = 'all'

/** A change already made: how much, for how long, or not at all. New ones are made in the table (WeekNumbersSheet). */
export function ChangeSheet({ program, week, routines, index, saving, error, onSave, onClose }: {
  program: MyProgram
  week: number
  routines: Routine[]
  index: number
  saving: boolean
  error: string | null
  onSave: (next: MyProgram) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const exercises = weekExercises(program.weeks[week - 1], routines)
  const initial = program.weeks[week - 1].changes[index]
  const [target, setTarget] = useState(initial?.exercise_id ?? ALL)
  const [scope, setScope] = useState<ChangeScope>(initial?.scope ?? 'onward')
  const [values, setValues] = useState({
    reps: showSigned(initial?.reps ?? 0), weight: showSigned(Number(initial?.weight_kg ?? 0)),
    sets: showSigned(initial?.sets ?? 0), seconds: showSigned(initial?.seconds ?? 0), rpe: showSigned(Number(initial?.rpe ?? 0)),
  })
  const [invalid, setInvalid] = useState<string | null>(null)
  const chosen = exercises.find((e) => e.exercise.id === target)
  // An exercise no longer trained this week stays selectable, so editing the change does not move it.
  const elsewhere = target !== ALL && !chosen ? routines.flatMap((r) => r.exercises).find((e) => e.exercise.id === target)?.exercise : undefined
  const all = target === ALL
  // A change for one workout (and one appearance in it) stays there while it is about the same exercise.
  const scoped = initial?.routine_id && (all ? null : target) === initial.exercise_id ? { routine_id: initial.routine_id, occurrence: initial.occurrence ?? null } : null
  const scopedRoutine = scoped ? routines.find((r) => r.id === scoped.routine_id) : undefined
  const uses = (field: 'reps' | 'weight' | 'seconds') => {
    const list = all ? exercises : chosen ? [chosen] : []
    const timed = (m: string) => m === 'duration' || m === 'distance_duration'
    if (field === 'seconds') return list.some((e) => timed(e.exercise.measurement))
    if (field === 'reps') return !list.length || list.some((e) => !timed(e.exercise.measurement))
    return !list.length || list.some((e) => !timed(e.exercise.measurement) && e.exercise.measurement !== 'bodyweight_reps')
  }

  const draft = (): ProgramChange | null => {
    const read = (text: string) => signedNumber(text)
    const [reps, weight, sets, seconds, rpe] = [read(values.reps), read(values.weight), read(values.sets), read(values.seconds), read(values.rpe)]
    if (reps === null || weight === null || sets === null || seconds === null || rpe === null) return null
    if (!Number.isInteger(rpe * 2)) return null
    if (![reps, sets, seconds].every(Number.isInteger)) return null
    if (Object.entries({ reps, weight, sets, seconds, rpe }).some(([field, value]) => Math.abs(value) > CHANGE_LIMITS[field as Field])) return null
    return {
      exercise_id: all ? null : target, ...scoped, scope,
      reps: uses('reps') ? reps : 0, weight_kg: (uses('weight') ? weight : 0).toFixed(2), sets, seconds: uses('seconds') ? seconds : 0, rpe: rpe.toFixed(1),
    }
  }
  const change = draft()
  const empty = !change || (!change.reps && !Number(change.weight_kg) && !change.sets && !change.seconds && !Number(change.rpe))
  const units = { kg: t('myProgram.unitKg') }
  const without = setChange(program, week, null, index)
  const next = change && !empty ? setChange(program, week, change, index) : without
  // In that workout: the exercise at its appearance, or its first three for a change of every exercise.
  const at = scopedRoutine ? placesIn(scopedRoutine).flatMap((place, i) => (all || (scopedRoutine.exercises[i].exercise.id === target && (!scoped!.occurrence || place.occurrence === scoped!.occurrence)) ? [i] : [])).slice(0, all ? 3 : 1) : []
  const preview = scopedRoutine && at.length
    ? at.map((i) => ({ id: `${i}`, name: scopedRoutine.exercises[i].exercise.name, before: describeSets(routineInWeek(scopedRoutine, without.weeks, week).exercises[i], units), after: describeSets(routineInWeek(scopedRoutine, next.weeks, week).exercises[i], units) }))
    : (all ? exercises.slice(0, 3) : chosen ? [chosen] : []).map((item) => {
      const describe = (p: MyProgram) => describeSets(routineInWeek({ exercises: [item] } as Routine, p.weeks, week).exercises[0], units)
      return { id: item.exercise.id, name: item.exercise.name, before: describe(without), after: describe(next) }
    })

  const onSubmit = () => {
    if (!change) return setInvalid(t('myProgram.change.invalid'))
    if (empty) return setInvalid(t('myProgram.change.nothing'))
    setInvalid(null)
    onSave(next)
  }

  return (
    <BottomSheet label={t('myProgram.change.title')} kicker={t('myProgram.week', { week })} title={t('myProgram.change.editTitle')} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-4 pb-2">
        <SelectField label={t('myProgram.change.exercise')} name="change-exercise" value={target} onChange={(e) => setTarget(e.target.value)}>
          {elsewhere && <option value={elsewhere.id}>{elsewhere.name}</option>}
          {exercises.map((e) => <option key={e.exercise.id} value={e.exercise.id}>{e.exercise.name}</option>)}
          <option value={ALL}>{t('myProgram.change.all')}</option>
        </SelectField>
        {scopedRoutine && <p className="-mt-2 text-sm text-muted">{t(scoped!.occurrence ? 'myProgram.change.onlyInAt' : 'myProgram.change.onlyIn', { name: scopedRoutine.name, occurrence: scoped!.occurrence })}</p>}

        <div className="grid grid-cols-2 gap-3">
          {uses('reps') && <Stepper label={t('myProgram.change.reps')} value={values.reps} step={1} onChange={(reps) => setValues((v) => ({ ...v, reps }))} />}
          {uses('weight') && <Stepper label={t('myProgram.change.weight')} value={values.weight} step={STEPS.weight} onChange={(weight) => setValues((v) => ({ ...v, weight }))} />}
          {uses('seconds') && <Stepper label={t('myProgram.change.seconds')} value={values.seconds} step={5} onChange={(seconds) => setValues((v) => ({ ...v, seconds }))} />}
          <Stepper label={t('myProgram.change.sets')} value={values.sets} step={1} onChange={(sets) => setValues((v) => ({ ...v, sets }))} />
          <Stepper label="RPE" value={values.rpe} step={STEPS.rpe} onChange={(rpe) => setValues((v) => ({ ...v, rpe }))} />
        </div>

        {preview.length > 0 && !empty && (
          <div aria-live="polite" className="rounded-2xl bg-card p-3 text-sm ring-1 ring-line">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted">{t('myProgram.change.result', { week })}</p>
            {preview.map((p) => (
              <p key={p.id} className="mt-1 tabular-nums">
                {all && <span className="block text-muted">{p.name}</span>}
                <span className="text-muted">{p.before}</span> → <span className="font-semibold">{p.after}</span>
              </p>
            ))}
          </div>
        )}

        <ChoiceCards
          name="change-scope"
          legend={t('myProgram.change.scope')}
          options={SCOPES.map((value) => ({ value, title: t(`myProgram.scope.${value}`), text: t(`myProgram.scopeText.${value}`, { week }) }))}
          value={scope}
          onChange={setScope}
        />

        <FormError message={invalid ?? error} />
        <Button onClick={onSubmit} disabled={saving}>{saving ? t('common.saving') : t('common.save')}</Button>
        <Button variant="ghost" className="text-danger" disabled={saving} onClick={() => onSave(setChange(program, week, null, index))}>{t('myProgram.change.remove')}</Button>
      </div>
    </BottomSheet>
  )
}

/** "+2", "-2,5" or "" (0); null when it is not a number. */
function signedNumber(text: string): number | null {
  const clean = text.trim().replace(/[−–]/g, '-')
  if (!clean || clean === '-' || clean === '+') return 0
  const value = parseDecimal(clean.replace(/^[+-]/, ''))
  return value === null ? null : clean.startsWith('-') ? -value : value
}

const showSigned = (value: number) => (value > 0 ? `+${formatDecimal(value)}` : formatDecimal(value).replace('-', '−'))

function Stepper({ label, value, step, onChange }: { label: string; value: string; step: number; onChange: (value: string) => void }) {
  const { t } = useTranslation()
  const move = (by: number) => {
    onChange(showSigned(Math.round(((signedNumber(value) ?? 0) + by) * 100) / 100))
  }
  const button = 'grid size-11 shrink-0 place-items-center rounded-xl bg-brand-soft text-xl font-semibold text-brand-dark active:bg-line'
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      <div className="flex items-center gap-1">
        <button type="button" className={button} aria-label={t('myProgram.change.less', { label })} onClick={() => move(-step)}>−</button>
        <input
          aria-label={label} value={value} inputMode="text" onFocus={(e) => e.target.select()} onChange={(e) => onChange(e.target.value)}
          className="min-h-11 w-full min-w-0 rounded-xl border border-line bg-card px-1 text-center text-base font-semibold tabular-nums outline-none focus:border-brand"
        />
        <button type="button" className={button} aria-label={t('myProgram.change.more', { label })} onClick={() => move(step)}>+</button>
      </div>
    </div>
  )
}
