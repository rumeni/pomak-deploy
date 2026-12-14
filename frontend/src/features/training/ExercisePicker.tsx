import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Field, FormError, ScreenHeader, SelectField } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { uuid } from '../../lib/uuid'
import { useDebounced } from '../../lib/useDebounced'
import { useCreateExercise, useExercises, type Exercise, type Muscle, type NewExercise } from './api'
import { EQUIPMENT, MEASUREMENTS, MUSCLES } from './labels'
import { ExerciseThumbButton } from './ExerciseHeading'
import { ExerciseInfoSheet } from './ExerciseInfoSheet'
import { MuscleMap } from './MuscleMap'
import { filterRegion } from './muscleRegions'
import { KalExerciseFilters } from './KalExerciseFilters'

/** Izbor vežbi preko celog ekrana. Može da se izabere više vežbi odjednom. */
/**
 * Exercise library picker. `mode="replace"` picks exactly one exercise (to swap a card's
 * exercise during a workout); the default adds any number of them.
 */
export function ExercisePicker({
  onClose,
  onAdd,
  mode = 'add',
  onAddGroup,
}: {
  onClose: () => void
  onAdd: (exercises: Exercise[]) => void
  mode?: 'add' | 'replace'
  onAddGroup?: (exercises: Exercise[]) => void
}) {
  const single = mode === 'replace'
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const [muscle, setMuscle] = useState<Muscle | ''>('')
  const [showMap, setShowMap] = useState(false)
  const mapOpenRef = useRef(false)
  const [region, setRegion] = useState('')
  const [focus, setFocus] = useState('')
  const [joint, setJoint] = useState('')
  const [selected, setSelected] = useState<Exercise[]>([])
  const [creating, setCreating] = useState(false)
  const [info, setInfo] = useState<Exercise | null>(null)
  const search = useDebounced(q)
  const { data: exercises, isLoading, isError } = useExercises(search, muscle, focus, joint)

  const visibleExercises = filterRegion(exercises, muscle, region)
  const chooseMuscle = (value: Muscle | '') => { setMuscle(value); setRegion(''); setFocus(''); setJoint('') }

  // Sistemsko "nazad" zatvara izbor umesto da napusti ceo ekran rutine: izbor dodaje
  // svoj zapis u istoriju, a zatvaranje (bilo kojim putem) ide preko history.back().
  const onCloseRef = useRef(onClose)
  useEffect(() => {
    onCloseRef.current = onClose
  }, [onClose])
  useEffect(() => {
    window.history.pushState({ picker: true }, '')
    const onPop = () => {
      if (mapOpenRef.current) {
        mapOpenRef.current = false
        setShowMap(false)
      } else onCloseRef.current()
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const close = () => window.history.back()
  const openMap = () => {
    window.history.pushState({ picker: true, anatomy: true }, '')
    mapOpenRef.current = true
    setShowMap(true)
  }

  const toggle = (exercise: Exercise) =>
    setSelected((list) =>
      list.some((e) => e.id === exercise.id)
        ? list.filter((e) => e.id !== exercise.id)
        : single ? [exercise] : [...list, exercise])

  if (showMap) {
    return <Overlay><MuscleMap initialMuscle={muscle} initialRegion={region} onClose={close}
      onApply={(value, area) => {
        setMuscle(value)
        setRegion(area)
        setFocus('')
        setJoint('')
        setQ('')
        close()
      }}/></Overlay>
  }

  if (creating) {
    return (
      <Overlay>
        <CreateExerciseForm
          initialName={q}
          onCancel={() => setCreating(false)}
          onCreated={(exercise) => {
            setCreating(false)
            setSelected((list) => (single ? [exercise] : [...list, exercise]))
          }}
        />
      </Overlay>
    )
  }

  const filters: { value: Muscle | ''; label: string }[] = [
    { value: '', label: t('picker.all') },
    ...MUSCLES.map((m) => ({ value: m, label: t(`muscle.${m}`) })),
  ]

  return (
    <Overlay>
      <ScreenHeader title={single ? t('picker.replaceTitle') : t('picker.title')} onBack={close} />
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 bg-surface px-4 pb-2 pt-3">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('picker.searchPlaceholder')}
          aria-label={t('picker.searchAria')}
          className="min-h-12 w-full rounded-xl border border-line bg-card px-4 text-base outline-none focus:border-brand"
        />
        <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-1">
          {filters.map((m) => (
            <button
              key={m.value}
              type="button"
              onClick={() => chooseMuscle(m.value)}
              aria-pressed={muscle === m.value}
              className={`min-h-9 shrink-0 rounded-full px-4 text-sm font-medium ${
                muscle === m.value ? 'bg-brand text-white' : 'bg-card text-ink ring-1 ring-line'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
        <KalExerciseFilters muscle={muscle} focus={focus} joint={joint} setFocus={(value) => { setFocus(value); setRegion('') }} setJoint={setJoint} />
      </div>

      <div className="px-4">
        <button type="button" onClick={openMap}
          className="mx-auto flex min-h-12 w-full max-w-xl items-center justify-between rounded-xl border border-line bg-card px-4 font-semibold">
          <span>{t('anatomy.title')}</span><span aria-hidden="true" className="text-accent">›</span>
        </button>
        {region && <button type="button" className="my-2 min-h-10 rounded-full border border-accent px-3 text-sm font-semibold" onClick={() => setRegion('')}>{t('anatomy.' + region)} ×</button>}
      </div>
      <ul className="flex flex-col px-4 pb-40">
        {isLoading && <li className="py-6 text-center text-muted">{t('common.loading')}</li>}
        {isError && <li className="py-6 text-center text-danger">{t('picker.loadFailed')}</li>}
        {visibleExercises?.length === 0 && <li className="py-6 text-center text-muted">{t('picker.noResults', { q: search })}</li>}
        {visibleExercises?.map((exercise) => {
          const isSelected = selected.some((e) => e.id === exercise.id)
          return (
            <li key={exercise.id} className="border-b border-line last:border-0">
              <label className="flex min-h-16 cursor-pointer items-center gap-3 py-2">
                <input
                  type={single ? 'radio' : 'checkbox'}
                  name={single ? 'replace-exercise' : undefined}
                  checked={isSelected}
                  onChange={() => toggle(exercise)}
                  // A radio cannot be unchecked by itself; a second tap clears the choice.
                  onClick={() => single && isSelected && toggle(exercise)}
                  className="size-5 shrink-0 accent-brand"
                />
                <ExerciseThumbButton exercise={exercise} onClick={() => setInfo(exercise)} label={t('exerciseInfo.open', { name: exercise.name })} />
                <span className="flex-1">
                  <span className="block font-medium">{exercise.name}</span>
                  <span className="block text-sm text-muted">
                    {t(`muscle.${exercise.muscle}`)} · {t(`equipment.${exercise.equipment}`)}
                    {exercise.coach_name ? ` · ${t('picker.fromCoach', { name: exercise.coach_name })}` : exercise.is_custom && ` · ${t('picker.myExercise')}`}
                  </span>
                </span>
              </label>
            </li>
          )
        })}
      </ul>

      {info && <ExerciseInfoSheet exercise={info} onClose={() => setInfo(null)} />}

      <div className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card">
        <div className="mx-auto flex max-w-xl flex-col gap-2 p-3">
          <Button
            onClick={() => {
              onAdd(selected)
              close()
            }}
            disabled={!selected.length}
          >
            {single
              ? selected.length ? t('picker.replaceWith', { name: selected[0].name }) : t('picker.chooseOne')
              : selected.length ? t('picker.add', { count: selected.length }) : t('picker.choose')}
          </Button>
          {!single && onAddGroup && (selected.length === 2 || selected.length === 3) && <Button variant="secondary" onClick={() => { onAddGroup(selected); close() }}>{t(selected.length === 2 ? 'routine.studioAddSuperset' : 'routine.studioAddTriset')}</Button>}
          <Button variant="ghost" onClick={() => setCreating(true)}>
            {t('picker.createOwn')}
          </Button>
        </div>
      </div>
    </Overlay>
  )
}

function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-0 z-30 overflow-y-auto bg-surface">{children}</div>
}

function CreateExerciseForm({
  initialName,
  onCancel,
  onCreated,
}: {
  initialName: string
  onCancel: () => void
  onCreated: (exercise: Exercise) => void
}) {
  const { t } = useTranslation()
  const create = useCreateExercise()
  // Repeated POSTs for this form reuse one UUID, including after a lost response.
  const [createId] = useState(uuid)
  const [form, setForm] = useState<NewExercise>({
    name: initialName,
    equipment: 'machine',
    measurement: 'weight_reps',
    muscle: 'chest',
    load_mode: 'total',
    unilateral: false,
  })
  const set = <K extends keyof NewExercise>(key: K, value: NewExercise[K]) => setForm((f) => ({ ...f, [key]: value }))
  const perSideRelevant = form.equipment === 'dumbbell' || form.equipment === 'kettlebell'

  return (
    <>
      <ScreenHeader title={t('newExercise.title')} onBack={onCancel} />
      <form
        className="mx-auto flex max-w-xl flex-col gap-4 p-4"
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate({
            ...form, id: createId, load_mode: perSideRelevant ? form.load_mode : 'total',
            unilateral: form.measurement !== 'distance_duration' && !!form.unilateral,
          }, { onSuccess: onCreated })
        }}
      >
        <Field label={t('newExercise.name')} name="name" value={form.name} onChange={(e) => set('name', e.target.value)} autoFocus />
        <SelectField label={t('newExercise.muscle')} name="muscle" value={form.muscle} onChange={(e) => set('muscle', e.target.value as NewExercise['muscle'])}>
          {MUSCLES.map((m) => (
            <option key={m} value={m}>
              {t(`muscle.${m}`)}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('newExercise.equipment')} name="equipment" value={form.equipment} onChange={(e) => set('equipment', e.target.value as NewExercise['equipment'])}>
          {EQUIPMENT.map((m) => (
            <option key={m} value={m}>
              {t(`equipment.${m}`)}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('newExercise.measurement')} name="measurement" value={form.measurement} onChange={(e) => set('measurement', e.target.value as NewExercise['measurement'])}>
          {MEASUREMENTS.map((m) => (
            <option key={m} value={m}>
              {t(`measurement.${m}`)}
            </option>
          ))}
        </SelectField>
        {perSideRelevant && (
          <SelectField label={t('newExercise.loadMode')} name="load_mode" value={form.load_mode} onChange={(e) => set('load_mode', e.target.value as NewExercise['load_mode'])}>
            <option value="per_side">{t('newExercise.perSide')}</option>
            <option value="total">{t('newExercise.total')}</option>
          </SelectField>
        )}
        {form.measurement !== 'distance_duration' && (
          <label className="flex min-h-12 items-start gap-3 rounded-xl bg-card px-3 py-2 ring-1 ring-line/70">
            <input
              type="checkbox"
              checked={!!form.unilateral}
              onChange={(e) => set('unilateral', e.target.checked)}
              className="mt-1 size-5 shrink-0 accent-brand"
            />
            <span>
              <span className="block font-semibold">{t('newExercise.unilateral')}</span>
              <span className="block text-sm text-muted">{t('newExercise.unilateralHint')}</span>
            </span>
          </label>
        )}
        <FormError message={create.isError ? errorMessage(create.error) : null} />
        <Button type="submit" disabled={create.isPending || !form.name.trim()}>
          {create.isPending ? t('common.saving') : t('newExercise.save')}
        </Button>
      </form>
    </>
  )
}
