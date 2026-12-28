import type { CoachTask } from './tasks'

export type TaskLinkKind = 'workout' | 'week' | 'client' | 'assign' | 'plan' | 'collaboration'

/** Where a task leads: straight to what it is about (the workout, the week, the plan, the package). */
export function taskLink(task: CoachTask): { to: string; kind: TaskLinkKind } {
  const client = `/trener/klijenti/${task.client.id}`
  if (task.data.workout_id) return { to: `${client}/trening/${task.data.workout_id}`, kind: 'workout' }
  switch (task.kind) {
    case 'weekly_checkin':
    case 'checkin_missing':
      return task.data.week_start ? { to: `${client}/nedelja?od=${task.data.week_start}`, kind: 'week' } : { to: client, kind: 'client' }
    case 'no_program':
    case 'program_finished':
      return { to: `/trener/programi/dodela?klijent=${task.client.id}`, kind: 'assign' }
    case 'program_ending':
      return { to: `${client}?tab=plan`, kind: 'plan' }
    case 'package_low':
    case 'package_expiring':
    case 'service_ending':
      return { to: `${client}?tab=collaboration`, kind: 'collaboration' }
    default:
      return { to: client, kind: 'client' }
  }
}
