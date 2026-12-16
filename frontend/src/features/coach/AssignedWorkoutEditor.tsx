import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, FormError, selectClass } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { uuid } from '../../lib/uuid'
import { parseDecimal } from '../../lib/format'
import { ExercisePicker } from '../training/ExercisePicker'
import type { Exercise } from '../training/api'
import { planDate } from './plans'
import { parseRepRange } from '../training/draft'
import { parseRpe } from '../workout/rpe'
import { useEditAssignedWorkout, type AssignedEditInput, type PlanRoutine, type PlanSet, type Weekday } from './plansApi'

type Row = { set_type: PlanSet['set_type']; reps: string; weight: string; rpe: string; seconds: string; distance: string }
const rowsOf = (e: PlanRoutine['exercises'][number]): Row[] => e.sets.map((s) => ({
  set_type: s.set_type, reps: s.reps_min == null ? '' : s.reps_max != null && s.reps_max !== s.reps_min ? `${s.reps_min}-${s.reps_max}` : String(s.reps_min),
  weight: s.weight_kg ?? '', rpe: s.rpe ?? '', seconds: s.duration_seconds == null ? '' : String(s.duration_seconds),
  distance: s.distance_m == null ? '' : String(s.distance_m),
}))
type Props = { clientId: string; connectionId: string; version: string; week: number; weekday: Weekday; revision: string; occurrenceDate?: string; sequential?: boolean; routine: PlanRoutine }

export function AssignedWorkoutEditor(props: Props) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return open ? <Editor {...props} onClose={() => setOpen(false)} />
    : <Button variant="secondary" className="mt-2 w-full" onClick={() => setOpen(true)}>{t('coachSpace.plan.editWorkout')}</Button>
}

function Editor({ clientId, connectionId, version, week, weekday, revision, occurrenceDate, sequential, routine, onClose }: Props & { onClose: () => void }) {
  const { t } = useTranslation()
  const [base] = useState({ revision, occurrenceDate, routine })
  const [index, setIndex] = useState(0)
  const [rows, setRows] = useState(() => rowsOf(base.routine.exercises[0]))
  const [scope, setScope] = useState<AssignedEditInput['scope']>('once')
  const [replacement, setReplacement] = useState<Exercise | null>(null)
  const [picking, setPicking] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState<{ signature: string; id: string } | null>(null)
  const [saved, setSaved] = useState(false)
  const save = useEditAssignedWorkout(clientId, version, week, weekday)
  const e = base.routine.exercises[index]
  const legacy = base.routine.exercises.some((item) => item.load_mode == null || item.unilateral == null)
  const stale = revision !== base.revision || occurrenceDate !== base.occurrenceDate
  const choose = (i: number) => { setIndex(i); setRows(rowsOf(base.routine.exercises[i])); setReplacement(null); setError(null) }
  const submit = () => {
    setError(null)
    if (stale || (legacy && !confirmed)) return
    try {
      const number = (value: string, max: number, integer = false) => {
        if (!value.trim()) return null
        const n = parseDecimal(value)
        if (n == null || n < (integer ? 1 : 0) || n > max || (integer && !Number.isInteger(n))) throw new Error(t('routine.errors.invalidNumber', { exercise: e.name, value }))
        return n
      }
      const sets: PlanSet[] = rows.map((r) => {
        const [reps_min, reps_max] = parseRepRange(r.reps)
        const weight = number(r.weight, 1000)
        const rpe = r.rpe.trim() ? parseRpe(r.rpe) : null
        if (r.rpe.trim() && rpe == null) throw new Error(t('routine.errors.invalidNumber', { exercise: e.name, value: r.rpe }))
        return { set_type: r.set_type, reps_min, reps_max, weight_kg: weight == null ? null : String(weight), rpe: rpe == null ? null : String(rpe),
          duration_seconds: number(r.seconds, 86400, true), distance_m: number(r.distance, 500000, true) }
      })
      const body = { connection_id: connectionId, revision: base.revision, scope, exercise_index: index, exercise_id: e.exercise_id,
        ...(replacement ? { replacement_id: replacement.id } : {}), sets, confirm_legacy: confirmed,
        ...(base.occurrenceDate ? { occurrence_date: base.occurrenceDate } : {}) }
      const signature = JSON.stringify(body)
      const id = attempt?.signature === signature ? attempt.id : uuid()
      setAttempt({ signature, id })
      save.mutate({ ...body, request_id: id }, { onSuccess: () => setSaved(true) })
    } catch (err) { setError(err instanceof Error ? err.message : t('errors.loadFailed')) }
  }
  const fields = e.measurement === 'duration' ? ['seconds'] as const : e.measurement === 'distance_duration' ? ['distance', 'seconds'] as const
    : e.measurement === 'bodyweight_reps' ? ['reps', 'rpe'] as const : ['reps', 'weight', 'rpe'] as const
  return <div className="mt-3 flex flex-col gap-3 rounded-2xl border border-line p-3">
    {saved ? <><p role="status" className="text-sm font-semibold">{t('coachSpace.plan.editSaved')}</p><Button onClick={onClose}>{t('common.close')}</Button></> : <>
      {base.occurrenceDate && !sequential && <p className="text-sm text-muted">{planDate(base.occurrenceDate)}</p>}
      <label className="text-sm font-semibold">{t('coachSpace.plan.editExercise')}
        <select className={`${selectClass} mt-1 w-full`} value={index} disabled={save.isPending} onChange={(event) => choose(Number(event.target.value))}>
          {base.routine.exercises.map((item, i) => <option key={i} value={i}>{item.name}</option>)}
        </select>
      </label>
      <Button variant="secondary" disabled={save.isPending} onClick={() => setPicking(true)}>{replacement?.name ?? t('coachSpace.plan.replaceExercise')}</Button>
      {rows.map((row, i) => <div key={i} className="flex flex-wrap items-end gap-2">
        <span className="self-center text-xs">{i + 1}</span>
        {fields.map((field) => <label key={field} className="min-w-16 flex-1 text-xs">{field === 'seconds' ? 's' : field === 'distance' ? 'm' : field === 'rpe' ? 'RPE' : t(`coachSpace.plan.${field}`)}
          <input className="app-input min-h-10 w-full rounded-xl border border-line bg-card px-2" inputMode={field === 'reps' ? 'text' : 'decimal'}
            value={row[field]} disabled={save.isPending} onChange={(event) => setRows((list) => list.map((r, j) => j === i ? { ...r, [field]: event.target.value } : r))} />
        </label>)}
      </div>)}
      <div className="flex gap-2">
        <Button variant="ghost" size="sm" disabled={!rows.length || rows.length >= 20 || save.isPending} onClick={() => setRows((list) => [...list, { ...list[list.length - 1] }])}>+ {t('coachSpace.plan.addSet')}</Button>
        <Button variant="ghost" size="sm" disabled={rows.length <= 1 || save.isPending} onClick={() => setRows((list) => list.slice(0, -1))}>− {t('coachSpace.plan.removeSet')}</Button>
      </div>
      <fieldset disabled={save.isPending} className="flex flex-col gap-2">
        <legend className="text-sm font-semibold">{t('coachSpace.plan.editScope')}</legend>
        {(['once', 'onward', 'future'] as const).map((s) => <label className="flex min-h-10 items-center gap-2 text-sm" key={s}><input type="radio" checked={scope === s} onChange={() => setScope(s)} />{t(s === 'once' ? 'coachSpace.plan.scopeOnce' : s === 'onward' ? 'coachSpace.plan.scopeOnward' : 'coachSpace.plan.scopeFuture')}</label>)}
        {scope !== 'once' && <p className="text-xs text-muted">{t('coachSpace.plan.scopeHint')}</p>}
        {legacy && <label className="flex gap-2 text-sm"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />{t('coachSpace.plan.legacyConfirm')}</label>}
      </fieldset>
      <FormError message={stale ? t('coachSpace.plan.staleEdit') : error ?? (save.isError ? errorMessage(save.error) : null)} />
      <Button disabled={save.isPending || stale || !rows.length || (legacy && !confirmed)} onClick={submit}>{t(save.isPending ? 'common.saving' : 'coachSpace.plan.save')}</Button>
      <Button variant="ghost" disabled={save.isPending} onClick={onClose}>{t('common.back')}</Button>
    </>}
    {picking && <ExercisePicker mode="replace" onClose={() => setPicking(false)} onAdd={(chosen) => {
      const next = chosen[0]
      if (next && next.measurement === e.measurement && (e.load_mode == null || next.load_mode === e.load_mode) && (e.unilateral == null || !!next.unilateral === e.unilateral)) {
        setReplacement(next); setError(null)
      } else setError(t('coachSpace.plan.compatibleOnly'))
    }} />}
  </div>
}
