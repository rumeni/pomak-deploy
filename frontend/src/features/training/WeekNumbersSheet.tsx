import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError, SelectField } from '../../components/ui'
import { formatDecimal, parseDecimal } from '../../lib/format'
import type { Routine, RoutineExercise } from './api'
import {
  applyEdits, changeableFields, describeSets, editValue, plannedRange, routineInWeek, SCOPES, stepped,
  type ChangeScope, type Field, type MyProgram, type WeekEdits, placesIn } from './myProgram'
import type { ProgramEditor } from './useProgramEditor'

/**
 * A week's numbers as a table: its workouts, and in an opened one each exercise with its reps, kg,
 * sets and RPE as they are now, with − and +. What differs is saved as changes of this week.
 */
export function WeekNumbersSheet({ editor, program, routines, week, openAt, onClose }: {
  editor: ProgramEditor
  program: MyProgram
  routines: Routine[]
  week: number
  /** The workout (and exercise) to open at once. */
  openAt?: { routineId: string; exerciseId?: string }
  onClose: () => void
}) {
  const { t } = useTranslation()
  const trained = [...new Set(program.weeks[week - 1].days.map((d) => d.routine_id))].flatMap((id) => routines.find((r) => r.id === id) ?? [])
  const [open, setOpen] = useState<string | null>(openAt?.routineId ?? (trained.length === 1 ? trained[0].id : null))
  const [edits, setEdits] = useState<WeekEdits>({})
  const [scope, setScope] = useState<ChangeScope>('onward')
  const draft = applyEdits(program, week, edits, scope)
  const dirty = JSON.stringify(draft) !== JSON.stringify(program)
  const close = () => { if (!dirty || window.confirm(t('common.leaveUnsaved'))) onClose() }

  return (
    <BottomSheet label={t('myProgram.change.add')} kicker={t('myProgram.week', { week })} title={t('myProgram.change.add')} onClose={close}>
      <div className="mt-3 flex flex-col gap-3">
        {trained.length === 0 && <p className="text-sm text-muted">{t('myProgram.change.noWorkouts')}</p>}
        {trained.map((routine) => {
          const shown = open === routine.id
          const now = shown ? routineInWeek(routine, draft.weeks, week) : routine
          const before = shown ? routineInWeek(routine, program.weeks, week) : routine
          // A change belongs to the exercise, so an exercise that is there twice is shown once.
          const rows = routine.exercises.map((item, i) => ({ item, i })).filter(({ item, i }) => routine.exercises.findIndex((e) => e.exercise.id === item.exercise.id) === i)
          return (
            <section key={routine.id} className="rounded-2xl bg-card ring-1 ring-line">
              <button type="button" aria-expanded={shown} onClick={() => setOpen(shown ? null : routine.id)} className="flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl px-4 py-2 text-left active:bg-brand-soft">
                <span className="min-w-0">
                  <span className="block truncate font-bold">{routine.name}</span>
                  <span className="block text-xs text-muted">{t('training.exercises', { count: routine.exercises.length })}</span>
                </span>
                <svg viewBox="0 0 24 24" aria-hidden className={`size-5 shrink-0 text-muted ${shown ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              {shown && (
                <ul className="border-t border-line">
                  {rows.map(({ item, i }) => (
                    <ExerciseNumbers
                      key={item.exercise.id} item={item} now={now.exercises[i]} before={before.exercises[i]} focused={openAt?.exerciseId === item.exercise.id}
                      alsoIn={trained.filter((r) => r.id !== routine.id && r.exercises.some((e) => e.exercise.id === item.exercise.id)).map((r) => r.name)}
                      onChange={(field, value) => setEdits((old) => editValue(program, week, item, old, field, value, placesIn(routine)[i]))}
                      onReset={(field) => setEdits((old) => ({ ...old, [item.exercise.id]: { ...old[item.exercise.id], [field]: 0 } }))}
                    />
                  ))}
                </ul>
              )}
            </section>
          )
        })}
        {trained.length > 0 && (
          <div className="sticky -bottom-4 -mx-4 -mb-4 flex flex-col gap-2 border-t border-line bg-surface px-4 pb-4 pt-3">
            <SelectField label={t('myProgram.change.scope')} name="change-scope" value={scope} onChange={(e) => setScope(e.target.value as ChangeScope)}>
              {SCOPES.map((value) => <option key={value} value={value}>{t(`myProgram.scope.${value}`)}</option>)}
            </SelectField>
            <FormError message={editor.error} />
            <Button disabled={!dirty || editor.saving} onClick={() => editor.save(draft, onClose)}>{t(editor.saving ? 'common.saving' : 'common.save')}</Button>
          </div>
        )}
      </div>
    </BottomSheet>
  )
}

/** One exercise: what it has in week 1, and its numbers of this week to change. */
function ExerciseNumbers({ item, now, before, alsoIn, focused, onChange, onReset }: {
  /** As in the starting plan, as it would be now, and as the week had it before this edit. */
  item: RoutineExercise
  now: RoutineExercise
  before: RoutineExercise
  /** Other workouts of the week with this exercise: they change together. */
  alsoIn: string[]
  focused: boolean
  onChange: (field: Field, value: number) => void
  onReset: (field: Field) => void
}) {
  const { t } = useTranslation()
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => { if (focused) row.current?.scrollIntoView({ block: 'center' }) }, [focused])
  const { name } = item.exercise
  const fields = changeableFields(item.exercise)
  return (
    <li ref={row} className="border-b border-line px-3 py-3 last:border-0">
      <p className="font-semibold">{name}</p>
      <p className="text-xs text-muted tabular-nums">{t('myProgram.was', { plan: describeSets(item, { kg: t('myProgram.unitKg') }) })}</p>
      {alsoIn.length > 0 && <p className="text-xs text-muted">{t('myProgram.change.alsoIn', { names: alsoIn.join(', ') })}</p>}
      <div className="mt-2 grid gap-2" style={{ gridTemplateColumns: `repeat(${fields.length}, minmax(0, 1fr))` }}>
        {fields.map((field) => {
          const value = plannedRange(now, field)
          const was = plannedRange(before, field)
          return (
            <NumberField
              key={field} label={t(`myProgram.column.${field}`)} of={name} value={value} changed={value?.low !== was?.low || value?.high !== was?.high}
              less={stepped(now, field, -1)} more={stepped(now, field, 1)} onChange={(next) => onChange(field, next)} onReset={() => onReset(field)}
            />
          )
        })}
      </div>
    </li>
  )
}

/** A number with − and +, which can be typed as well. Sets that differ ("50–60") move together. */
function NumberField({ label, of, value, changed, less, more, onChange, onReset }: {
  label: string
  of: string
  value: { low: number; high: number } | null
  changed: boolean
  less: number | null
  more: number | null
  onChange: (value: number) => void
  onReset: () => void
}) {
  const { t } = useTranslation()
  const [typing, setTyping] = useState<string | null>(null)
  const differs = !!value && value.low !== value.high
  const shown = value ? (differs ? `${formatDecimal(value.low)}–${formatDecimal(value.high)}` : formatDecimal(value.low)) : ''
  const type = (text: string) => {
    setTyping(text)
    const number = parseDecimal(text)
    if (!text.trim()) onReset()
    else if (number !== null) onChange(number)
  }
  const button = 'grid h-11 min-w-0 flex-1 place-items-center text-xl font-semibold text-brand-dark active:bg-line disabled:opacity-30'
  return (
    <div className="min-w-0">
      <p aria-hidden className="text-center text-xs font-semibold text-muted">{label}</p>
      <div className={`mt-1 overflow-hidden rounded-xl bg-surface ring-1 ${changed ? 'ring-2 ring-accent' : 'ring-line'}`}>
        <input
          aria-label={`${of}: ${label}`} value={typing ?? shown} placeholder="–" readOnly={differs} inputMode="decimal"
          onFocus={(e) => e.target.select()} onChange={(e) => type(e.target.value)} onBlur={() => setTyping(null)}
          className={`h-11 w-full min-w-0 bg-transparent px-1 text-center font-bold tabular-nums outline-none focus:bg-card ${differs ? 'text-sm' : 'text-base'}`}
        />
        <div className="flex divide-x divide-line border-t border-line">
          <button type="button" className={button} disabled={less === null} aria-label={t('myProgram.change.less', { label: `${of}, ${label}` })} onClick={() => onChange(less!)}>−</button>
          <button type="button" className={button} disabled={more === null} aria-label={t('myProgram.change.more', { label: `${of}, ${label}` })} onClick={() => onChange(more!)}>+</button>
        </div>
      </div>
    </div>
  )
}
