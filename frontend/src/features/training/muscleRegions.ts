import type { Exercise, Muscle } from './api'

// Stable library slugs, independent of the currently displayed language.
// A region denotes training emphasis, not anatomical isolation.
export const REGIONS = {
  chest: {
    upper: ['incline-bench-press','incline-dumbbell-press','incline-dumbbell-fly','low-cable-fly','decline-push-up'],
    middle: ['bench-press','dumbbell-bench-press','dumbbell-fly','cable-crossover','pec-deck','push-up','smith-bench-press','chest-press-machine','knee-push-up'],
    lower: ['decline-bench-press','incline-push-up'],
  },
  back: {
    lats: ['pull-up','weighted-pull-up','assisted-pull-up','lat-pulldown','chin-up','close-grip-pulldown','straight-arm-pulldown','dumbbell-row','single-arm-cable-row'],
    upperBack: ['barbell-row','seated-cable-row','t-bar-row','chest-supported-row','machine-row','inverted-row','rack-pull'],
    lowerBack: ['deadlift','back-extension','superman','trap-bar-deadlift'],
  },
  shoulders: {
    frontDelt: ['overhead-press','dumbbell-shoulder-press','front-raise','arnold-press','machine-shoulder-press','landmine-press','push-press','pike-push-up','plate-front-raise'],
    sideDelt: ['lateral-raise','cable-lateral-raise','machine-lateral-raise','upright-row','overhead-press','dumbbell-shoulder-press'],
    rearDelt: ['rear-delt-fly','face-pull','reverse-pec-deck','band-pull-apart'],
    traps: ['shrug','barbell-shrug','upright-row'],
  },
  legs: {
    quads: ['back-squat','front-squat','goblet-squat','leg-press','dumbbell-lunge','bulgarian-split-squat','leg-extension','step-up','hack-squat','smith-squat','bodyweight-squat','walking-lunge','reverse-lunge','split-squat','wall-sit','jump-squat','box-jump'],
    hamstrings: ['romanian-deadlift','leg-curl','good-morning','dumbbell-romanian-deadlift','seated-leg-curl','nordic-curl'],
    calves: ['calf-raise','seated-calf-raise','leg-press-calf-raise'],
    adductors: ['hip-adduction','lateral-lunge'],
  },
} satisfies Partial<Record<Muscle, Record<string, string[]>>>

export function muscleRegions(muscle: Muscle | ''): Record<string, string[]> {
  if (muscle && Object.prototype.hasOwnProperty.call(REGIONS, muscle)) return REGIONS[muscle as keyof typeof REGIONS]
  return {}
}

export function filterRegion(exercises: Exercise[] | undefined, muscle: Muscle | '', region: string): Exercise[] | undefined {
  const slugs = muscleRegions(muscle)[region]
  if (!slugs) return exercises
  return exercises?.filter(exercise => exercise.muscle === muscle && !!exercise.slug && slugs.includes(exercise.slug))
}
