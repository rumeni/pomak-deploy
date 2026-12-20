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
    traps: ['shrug','barbell-shrug','upright-row','dumbbell-upright-row','cable-upright-row'],
  },
  shoulders: {
    frontDelt: ['overhead-press','dumbbell-shoulder-press','front-raise','arnold-press','machine-shoulder-press','landmine-press','push-press','pike-push-up','plate-front-raise'],
    sideDelt: ['lateral-raise','cable-lateral-raise','machine-lateral-raise','upright-row','overhead-press','dumbbell-shoulder-press'],
    rearDelt: ['rear-delt-fly','face-pull','reverse-pec-deck','band-pull-apart'],
  },
  legs: {
    quads: ['back-squat','front-squat','goblet-squat','leg-press','dumbbell-lunge','bulgarian-split-squat','leg-extension','step-up','hack-squat','smith-squat','bodyweight-squat','walking-lunge','reverse-lunge','split-squat','wall-sit','jump-squat','box-jump'],
    hamstrings: ['romanian-deadlift','leg-curl','good-morning','dumbbell-romanian-deadlift','seated-leg-curl','nordic-curl'],
    calves: ['calf-raise','seated-calf-raise','leg-press-calf-raise'],
    adductors: ['hip-adduction','lateral-lunge'],
  },
  biceps: {
    flexion: ['barbell-curl','dumbbell-curl','preacher-curl','cable-curl','ez-bar-curl','incline-dumbbell-curl','concentration-curl','machine-curl','dumbbell-preacher-curl'],
    brachialis: ['hammer-curl','reverse-curl','cable-hammer-curl'],
  },
  triceps: {
    pressing: ['dips','triceps-pushdown','close-grip-bench-press','weighted-dips','assisted-dips','bench-dips','rope-pushdown','dumbbell-kickback','diamond-push-up','triceps-dip-machine'],
    overhead: ['overhead-triceps-extension','overhead-cable-extension','skull-crusher','dumbbell-skull-crusher'],
  },
  core: {
    upperAbs: ['crunch','cable-crunch','sit-up','ab-wheel','plank'],
    lowerAbs: ['hanging-leg-raise','lying-leg-raise','hanging-knee-raise','reverse-crunch','hollow-hold','dead-bug','ab-wheel','mountain-climber'],
    obliques: ['side-plank','russian-twist','bicycle-crunch','pallof-press','plank'],
  },
  glutes: {
    gluteMax: ['hip-thrust','glute-bridge','cable-kickback','sumo-deadlift','single-leg-glute-bridge','hip-thrust-machine','cable-pull-through','donkey-kick','kettlebell-sumo-squat'],
    gluteMed: ['hip-abduction','cable-hip-abduction','fire-hydrant','band-lateral-walk'],
  },
} satisfies Partial<Record<Muscle, Record<string, string[]>>>

export function muscleRegions(muscle: Muscle | ''): Record<string, string[]> {
  if (muscle && Object.prototype.hasOwnProperty.call(REGIONS, muscle)) return REGIONS[muscle as keyof typeof REGIONS]
  return {}
}

// The source emphasis labels are not anatomy (e.g. the source groups calves
// under hamstrings and swaps the push-up incline/decline emphasis). Use the
// anatomical map's existing explicit entries first and supplement new variants.
const SOURCE_FOCUS: Record<string, string> = {
  upper: 'upper_chest', middle: 'middle_chest', lower: 'lower_chest',
  lats: 'back_width', upperBack: 'back_thickness', lowerBack: 'lower_back',
  frontDelt: 'front_delts', sideDelt: 'side_delts', rearDelt: 'rear_delts',
  quads: 'quads', hamstrings: 'hamstrings',
  overhead: 'triceps_long', pressing: 'triceps_lateral_medial',
}
const CALF_SLUGS = ['standing-calf-raise', 'smith-calf-raise', 'calf-raise', 'seated-calf-raise', 'leg-press-calf-raise']

export function filterRegion(exercises: Exercise[] | undefined, muscle: Muscle | '', region: string): Exercise[] | undefined {
  const slugs = muscleRegions(muscle)[region]
  if (!slugs) return exercises
  return exercises?.filter((exercise) => {
    const slug = exercise.slug
    if (!slug) return false
    const categories = exercise.kal_categories ?? []
    if (exercise.muscle !== muscle && !categories.some((c) => c.muscle === muscle)) return false
    if (slugs.includes(slug)) return true
    if (muscle === 'legs' && CALF_SLUGS.includes(slug)) return region === 'calves'
    if (slug === 'tibialis-raise' || slug === 'incline-push-up' || slug === 'decline-push-up') return false
    if (muscle === 'biceps' && region === 'flexion') return categories.some((c) => c.muscle === 'biceps') && slug !== 'hammer-curl'
    if (muscle === 'glutes' && region === 'gluteMax') return ['single-leg-hip-thrust', 'machine-kickback'].includes(slug)
    const focus = SOURCE_FOCUS[region]
    return !!focus && categories.some((c) => c.muscle === muscle && c.focus === focus)
  })
}
