import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button, Field, FormError, ScreenHeader, SelectField } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useCloseOnBack } from '../../lib/backNavigation'
import { uuid } from '../../lib/uuid'
import { useDebounced } from '../../lib/useDebounced'
import { useCreateExercise, useExercises, type Exercise, type Muscle, type NewExercise } from './api'
import { EQUIPMENT, MEASUREMENTS, MUSCLES } from './labels'
import { ExerciseThumbButton } from './ExerciseHeading'
import { ExerciseInfoSheet } from './ExerciseInfoSheet'
import { MuscleMap, type MapView } from './MuscleMap'
import { WHOLE_BODY_GROUPS } from './muscleMapData'
import { filterRegion } from './muscleRegions'
import { KalExerciseFilters } from './KalExerciseFilters'

/** Where in the picker the person is; going back returns one step, with everything as it was left. */
type Step = 'body' | 'area' | 'list' | 'create'

/**
 * Exercise library picker over the whole screen. It opens on the muscle map; a muscle group leads to
 * its parts and then to its exercises. `mode="replace"` picks exactly one exercise (to swap a card's
 * exercise during a workout); the default adds any number of them, also from several muscle groups.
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
  const [steps, setSteps] = useState<Step[]>(['body'])
  const step = steps[steps.length - 1]
  const [view, setView] = useState<MapView>({ figure: 'male', side: 'front', muscle: '', region: '' })
  const [selected, setSelected] = useState<Exercise[]>([])
  const [typed, setTyped] = useState('')
  const [fromSearch, setFromSearch] = useState(false)

  // Every step is its own entry in the history, so the phone's and the browser's back button, the
  // arrow on the screen and "whole body" all do the same: one step back.
  const mayDiscard = () => !selected.length || window.confirm(t('picker.discardConfirm', { count: selected.length }))
  const leaving = useRef(false) // already decided: added, or given up
  const latest = useRef({ onClose, mayDiscard })
  useEffect(() => {
    latest.current = { onClose, mayDiscard }
  })
  useEffect(() => {
    // Mounting twice (React's StrictMode in development) must not leave two entries behind.
    if (!(window.history.state as { picker?: Step[] } | null)?.picker) window.history.pushState({ picker: ['body'] }, '')
    const onPop = (event: PopStateEvent) => {
      const there = (event.state as { picker?: Step[] } | null)?.picker
      // Back on the whole body after a search: the search field starts empty again.
      if (there?.length === 1) setTyped('')
      if (there) setSteps(there)
      else if (leaving.current || latest.current.mayDiscard()) latest.current.onClose()
      else window.history.go(1) // back onto the map, with everything still chosen
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const open = (next: Step) => {
    const there = [...steps, next]
    window.history.pushState({ picker: there }, '')
    setSteps(there)
  }
  const back = () => {
    if (step === 'body') {
      if (!mayDiscard()) return
      leaving.current = true
    }
    window.history.back()
  }
  useCloseOnBack(back)
  const finish = (save: (exercises: Exercise[]) => void) => {
    save(selected)
    leaving.current = true
    window.history.go(-steps.length)
  }

  const footer = selected.length > 0 && (
    <>
      <Button className="w-full" onClick={() => finish(onAdd)}>
        {single ? t('picker.replaceWith', { name: selected[0].name }) : t('picker.add', { count: selected.length })}
      </Button>
      {!single && onAddGroup && (selected.length === 2 || selected.length === 3) && (
        <Button className="w-full" variant="secondary" onClick={() => finish(onAddGroup)}>{t(selected.length === 2 ? 'routine.studioAddSuperset' : 'routine.studioAddTriset')}</Button>
      )}
    </>
  )

  if (step === 'create') {
    return (
      <Overlay key="create">
        <CreateExerciseForm
          initialName={typed}
          initialMuscle={view.muscle || 'chest'}
          onCancel={back}
          onCreated={(exercise) => {
            setSelected((list) => (single ? [exercise] : [...list, exercise]))
            window.history.back()
          }}
        />
      </Overlay>
    )
  }
  if (step === 'list') {
    return (
      <Overlay key="list">
        <ExerciseList
          autoFocus={fromSearch} view={view} single={single} selected={selected} footer={footer} typed={typed} onTyped={setTyped} onBack={back} onCreate={() => open('create')}
          onRegion={(region) => setView((v) => ({ ...v, region }))}
          onToggle={(exercise) => setSelected((list) =>
            list.some((e) => e.id === exercise.id) ? list.filter((e) => e.id !== exercise.id) : single ? [exercise] : [...list, exercise])}
        />
      </Overlay>
    )
  }
  return (
    <Overlay key={step}>
      <MuscleMap
        view={view} zoom={step === 'area'} title={t(single ? 'picker.replaceTitle' : 'picker.title')} footer={footer} onChange={setView} onBack={back}
        onPick={(next) => {
          setFromSearch(false)
          setView(next)
          setTyped('')
          open(WHOLE_BODY_GROUPS.includes(next.muscle as Muscle) ? 'list' : 'area')
        }}
        onResults={() => open('list')}
        search={
          <input
            type="search"
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value)
              if (!e.target.value.trim()) return
              // Typing a name skips the map: the list of every exercise opens with the search kept.
              setFromSearch(true)
              setView((v) => ({ ...v, muscle: '', region: '' }))
              open('list')
            }}
            placeholder={t('picker.searchPlaceholder')}
            aria-label={t('picker.searchAria')}
            enterKeyHint="search"
            className="min-h-12 w-full rounded-xl border border-line bg-card px-4 text-base outline-none focus:border-brand"
          />
        }
      />
    </Overlay>
  )
}

/** The exercises of the chosen muscle group (and its part), with a search by name. */
function ExerciseList({ autoFocus = false, view, single, selected, footer, typed, onTyped, onBack, onCreate, onRegion, onToggle }: {
  autoFocus?: boolean
  view: MapView
  single: boolean
  selected: Exercise[]
  footer: ReactNode
  typed: string
  onTyped: (text: string) => void
  onBack: () => void
  onCreate: () => void
  onRegion: (region: string) => void
  onToggle: (exercise: Exercise) => void
}) {
  const { t } = useTranslation()
  const [everywhere, setEverywhere] = useState(false)
  const [focus, setFocus] = useState('')
  const [joint, setJoint] = useState('')
  const [info, setInfo] = useState<Exercise | null>(null)
  const search = useDebounced(typed)
  const muscle = everywhere ? '' : view.muscle
  const region = everywhere ? '' : view.region
  const { data: exercises, isLoading, isError } = useExercises(search, muscle, everywhere ? '' : focus, everywhere ? '' : joint)
  const visible = filterRegion(exercises, muscle, region)

  return (
    <>
      <ScreenHeader title={muscle ? t(`muscle.${muscle}`) : t('picker.allExercises')} onBack={onBack} />
      <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-10 bg-surface px-4 pb-2 pt-3">
        <div className="mx-auto max-w-xl">
          <input
            type="search"
            value={typed}
            // Arrived by typing on the body map: keep typing here, the caret after the text.
            autoFocus={autoFocus}
            onFocus={(e) => { const end = e.currentTarget.value.length; e.currentTarget.setSelectionRange(end, end) }}
            onChange={(e) => { onTyped(e.target.value); if (!e.target.value.trim()) setEverywhere(false) }}
            placeholder={t('picker.searchPlaceholder')}
            aria-label={t('picker.searchAria')}
            className="min-h-12 w-full rounded-xl border border-line bg-card px-4 text-base outline-none focus:border-brand"
          />
          {!everywhere && <KalExerciseFilters muscle={muscle} focus={focus} joint={joint} setFocus={(value) => { setFocus(value); onRegion('') }} setJoint={setJoint} />}
          {region && <button type="button" className="mt-2 min-h-10 rounded-full border border-accent px-3 text-sm font-semibold" onClick={() => onRegion('')}>{t('anatomy.' + region)} ×</button>}
        </div>
      </div>
      <ul className="mx-auto flex max-w-xl flex-col px-4 pb-48">
        {isLoading && <li className="py-6 text-center text-muted">{t('common.loading')}</li>}
        {isError && <li className="py-6 text-center text-danger">{t('picker.loadFailed')}</li>}
        {visible?.length === 0 && <li className="py-6 text-center text-muted">{search ? t('picker.noResults', { q: search }) : t('picker.noneHere')}</li>}
        {visible?.map((exercise) => {
          const isSelected = selected.some((e) => e.id === exercise.id)
          return (
            <li key={exercise.id} className="border-b border-line last:border-0">
              <label className="flex min-h-16 cursor-pointer items-center gap-3 py-2">
                <input
                  type={single ? 'radio' : 'checkbox'}
                  name={single ? 'replace-exercise' : undefined}
                  checked={isSelected}
                  onChange={() => onToggle(exercise)}
                  // A radio cannot be unchecked by itself; a second tap clears the choice.
                  onClick={() => single && isSelected && onToggle(exercise)}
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
        {!everywhere && !!search.trim() && !isLoading && (
          <li><Button variant="secondary" className="my-3 w-full" onClick={() => setEverywhere(true)}>{t('picker.searchAll', { q: search })}</Button></li>
        )}
      </ul>

      {info && <ExerciseInfoSheet exercise={info} onClose={() => setInfo(null)} />}

      <div className="pb-safe fixed inset-x-0 bottom-0 z-20 border-t border-line bg-card">
        <div className="mx-auto flex max-w-xl flex-col gap-2 p-3">
          {footer || <Button disabled>{t(single ? 'picker.chooseOne' : 'picker.choose')}</Button>}
          <Button variant="ghost" onClick={onCreate}>{t('picker.createOwn')}</Button>
        </div>
      </div>
    </>
  )
}

function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-0 z-30 overflow-y-auto bg-surface">{children}</div>
}

function CreateExerciseForm({
  initialName,
  initialMuscle,
  onCancel,
  onCreated,
}: {
  initialName: string
  initialMuscle: Muscle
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
    muscle: initialMuscle,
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
