import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'

import { Button, FormError, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useBackTo } from '../../lib/backNavigation'
import { useStartWorkout } from '../workout/useStartWorkout'
import { useRoutines } from './api'
import type { Program } from './programs'
import { ProgramsSection } from './ProgramsSection'
import { useAddSuggested, useOwnCopies, usePrograms, useSuggestedWorkouts } from './usePrograms'
import { WorkoutSummary } from './WorkoutSummary'

/** Ready programs and single workouts are one place in the Training tab, with two tabs. */
function SuggestionTabs({ current }: { current: 'programs' | 'workouts' }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const tabs = [
    { value: 'programs' as const, to: '/trening/predlozi/programi', label: t('trainingHub.tabPrograms') },
    { value: 'workouts' as const, to: '/trening/predlozi/treninzi', label: t('trainingHub.tabWorkouts') },
  ]
  return (
    <div role="tablist" aria-label={t('trainingHub.suggestions')} className="grid grid-cols-2 gap-1.5">
      {tabs.map((tab) => (
        <button key={tab.value} type="button" role="tab" aria-selected={current === tab.value}
          onClick={() => current !== tab.value && navigate(tab.to, { replace: true })}
          className={`min-h-10 rounded-full border text-sm font-semibold ${current === tab.value ? 'border-brand bg-brand text-white' : 'border-line bg-card'}`}>
          {tab.label}
        </button>
      ))}
    </div>
  )
}

/** Trening → Predlozi → Programi. */
export function SuggestedProgramsPage() {
  const { t } = useTranslation()
  const back = useBackTo('/trening')
  const { data: routines } = useRoutines()
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('trainingHub.suggestions')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
        <SuggestionTabs current="programs" />
        <ProgramsSection routines={routines} />
      </div>
    </div>
  )
}

/** Trening → Predlozi → Treninzi: standalone expert workouts, plus program-derived options. */
export function SuggestedWorkoutsPage() {
  const { t } = useTranslation()
  const back = useBackTo('/trening')
  const { data, isLoading, isError } = useSuggestedWorkouts()
  const programWorkouts = usePrograms()
  const [showAll, setShowAll] = useState(false)
  const shown = data ?? []

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('trainingHub.suggestions')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <SuggestionTabs current="workouts" />
        <p className="text-sm text-muted">{t('trainingHub.suggestedWorkoutsIntro')}</p>
        {isLoading && <p className="py-6 text-center text-muted">{t('common.loading')}</p>}
        {isError && <p className="py-6 text-center text-danger">{t('training.loadFailed')}</p>}
        {shown.flatMap((program) => program.routines.map((_routine, index) => <SuggestedWorkout key={`${program.key}-${index}`} program={program} index={index} />))}
        <button type="button" onClick={() => setShowAll((v) => !v)} className="min-h-11 rounded-xl text-sm font-semibold text-brand-dark active:bg-brand-soft">
          {showAll ? t('programs.hide') : t('trainingHub.showProgramWorkouts')}
        </button>
        {showAll && programWorkouts.isLoading && <p className="text-muted">{t('common.loading')}</p>}
        {showAll && programWorkouts.isError && <p className="text-danger">{t('training.loadFailed')}</p>}
        {showAll && programWorkouts.data?.flatMap((program) => program.routines.map((_routine, index) => <SuggestedWorkout key={`${program.key}-${index}`} program={program} index={index} />))}
      </div>
    </div>
  )
}

function SuggestedWorkout({ program, index }: { program: Program; index: number }) {
  const { t } = useTranslation()
  const { data: routines } = useRoutines()
  const add = useAddSuggested()
  const start = useStartWorkout()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const workout = program.routines[index]
  const mine = useOwnCopies(routines, [program])(program, index)

  const run = async (then?: 'start') => {
    setBusy(true)
    setError(null)
    try {
      const routine = await add(program, index)
      if (then) await start(routine)
    } catch (e) {
      setError(errorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="app-card flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {program.recommended && <span className="rounded-full bg-accent px-2 py-0.5 font-semibold text-white">{t('programs.forYou')}</span>}
        {program.level !== 'all' && <span className="rounded-full bg-brand-soft px-2 py-0.5 font-semibold">{t(`programs.level_${program.level}`)}</span>}
        {program.sex === 'female' && <span className="rounded-full bg-brand-soft px-2 py-0.5 font-semibold">{t('programs.forWomen')}</span>}
        {mine && <span className="rounded-full bg-ink px-2 py-0.5 font-semibold text-white">{t('programs.inYourRoutines')}</span>}
      </div>
      <h2 className="text-lg font-bold tracking-tight">{workout.name}</h2>
      <p className="text-sm text-muted">{program.name} · {t('training.exercises', { count: workout.exercises.length })}</p>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="min-h-11 self-start rounded-full px-4 text-sm font-semibold ring-1 ring-line active:bg-brand-soft">
        {open ? t('programs.hide') : t('programs.preview')}
      </button>
      {open && <WorkoutSummary exercises={workout.exercises} />}
      <FormError message={error} />
      <div className="flex gap-2">
        {!mine && <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => void run()}>{t('trainingHub.addWorkout')}</Button>}
        <Button className="flex-1" disabled={busy} onClick={() => void run('start')}>{t('workout.start')}</Button>
      </div>
    </article>
  )
}
