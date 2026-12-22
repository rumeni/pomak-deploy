import { assignedRoutine } from '../coach/assignedRoutine'
import type { ClientPlan } from '../coach/plansApi'
import type { Routine } from './api'
import { nextOccurrence, routineInWeek, type MyProgram } from './myProgram'

/**
 * A workout started from the list of one's own workouts. When it is part of the program in force,
 * it is trained as that program prescribes it now (this week's numbers, its exact place), not as it
 * was in the first week. The coach's plan comes before one's own program, as on Today.
 */
export function asProgrammed(routine: Routine, coachPlan: ClientPlan | null | undefined, program: MyProgram | null | undefined): { routine: Routine; planFirst: boolean } {
  const current = coachPlan?.versions.find((v) => v.state === 'current')
  const days = current?.days.filter((d) => d.routine?.id === routine.id) ?? []
  if (current && days.length) {
    const open = current.week_slots?.find((s) => !s.done && days.some((d) => d.weekday === s.weekday))
    const day = days.find((d) => d.weekday === open?.weekday) ?? days[0]
    const exact = assignedRoutine(routine, day.routine!)
    if (!exact) return { routine, planFirst: true }
    return { routine: open ? { ...exact, assigned_slot: { version_id: current.id, index: open.index } } : exact, planFirst: true }
  }
  const place = program && nextOccurrence(program, routine.id)
  if (!place) return { routine, planFirst: false }
  const prescribed = routineInWeek(routine, program.weeks, place.week)
  return { routine: place.slot ? { ...prescribed, personal_slot: place.slot } : prescribed, planFirst: true }
}
