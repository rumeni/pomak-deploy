import type { TFunction } from 'i18next'
import { bothSides } from '../training/labels'
import { blocks } from '../training/supersets'
import { setProgress, suggestion, type ActiveExercise, type ActiveWorkout } from './model'

/** Platform-neutral view of the saved workout. Nothing here depends on a native bridge. */
export function workoutNoticeSnapshot(workout: ActiveWorkout, t: TFunction) {
  const { done, total } = setProgress(workout)
  let next: { item: ActiveExercise; index: number } | undefined
  // Supersets progress round by round, not all the sets of the first exercise.
  for (const { items } of blocks(workout.exercises)) {
    const rounds = Math.max(0, ...items.map((item) => item.sets.length))
    for (let index = 0; index < rounds && !next; index++) {
      const item = items.find((entry) => entry.sets[index] && !entry.sets[index].done)
      if (item) next = { item, index }
    }
    if (next) break
  }

  let exercise = workout.exercises.length ? t('workout.noticeNoPendingSets') : t('workout.noExercises')
  let setDetail = ''
  if (next) {
    const { item, index } = next
    const set = item.sets[index]
    const suggested = suggestion(workout, item, index)
    const value = (field: 'weight' | 'reps' | 'duration' | 'distance') => (set[field] || suggested[field]).trim()
    const sideWeight = item.exercise.load_mode === 'per_side' ? ' ×2' : ''
    const weight = value('weight') ? `${value('weight')} kg${sideWeight}` : ''
    const reps = bothSides(value('reps'), item.exercise)
    const duration = bothSides(value('duration'), item.exercise)
    const distance = value('distance') ? `${value('distance')} km` : ''
    let metrics = ''
    switch (item.exercise.measurement) {
      case 'weight_reps':
      case 'weighted_bodyweight':
      case 'assisted_bodyweight':
        metrics = weight && reps ? `${weight} × ${reps}` : weight || (reps ? t('workout.noticeReps', { reps }) : '')
        break
      case 'bodyweight_reps':
        metrics = reps ? t('workout.noticeReps', { reps }) : ''
        break
      case 'duration':
        metrics = duration
        break
      case 'distance_duration':
        metrics = [distance, duration].filter(Boolean).join(' · ')
        break
    }
    exercise = item.exercise.name
    setDetail = [t('workout.noticeSet', { current: index + 1, total: item.sets.length }), metrics].filter(Boolean).join(' · ')
  }
  return {
    exercise,
    setDetail,
    progressLabel: t('workout.noticeProgress', {
      done, total, exercisesDone: workout.exercises.filter((item) => item.sets.length > 0 && item.sets.every((set) => set.done)).length,
      exercisesTotal: workout.exercises.length,
    }),
    doneSets: done,
    totalSets: total,
    nextLabel: t('workout.noticeNext'),
    minusRest: t('workout.minus15'),
    plusRest: t('workout.plus15'),
    skipRest: t('workout.skipRest'),
    openLabel: t('workout.noticeOpen'),
  }
}
