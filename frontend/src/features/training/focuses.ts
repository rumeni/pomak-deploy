import type { Muscle } from './api'

/** Parts of each muscle group an exercise can be listed under (the server checks the same list). */
export const FOCUSES: Partial<Record<Muscle, string[]>> = {
  chest: ['upper_chest', 'middle_chest', 'lower_chest'],
  back: ['back_width', 'back_thickness', 'lower_back'],
  shoulders: ['front_delts', 'side_delts', 'rear_delts'],
  legs: ['quads', 'hamstrings'],
  glutes: ['glutes'],
  biceps: ['biceps_long', 'biceps_short', 'biceps_both'],
  triceps: ['triceps_long', 'triceps_lateral_medial'],
  core: ['core'],
  full_body: ['full_body'],
}

export const JOINTS = ['compound', 'isolation', 'other'] as const
