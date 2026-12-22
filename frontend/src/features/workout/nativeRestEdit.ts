import { getCurrentUserId } from '../../lib/currentUser'
import { db } from '../../lib/db'

/** Rest actions from the OS are conditional edits, never whole-workout replacements. */
export async function applyNativeRestEdit(ownerId: string, id: string, expectedEnd: number, restEnd: number): Promise<boolean> {
  if (!Number.isSafeInteger(restEnd) || restEnd < 0 || restEnd === expectedEnd || getCurrentUserId() !== ownerId) return false
  return db.transaction('rw', db.activeWorkout, async () => {
    const row = await db.activeWorkout.get(ownerId)
    if (getCurrentUserId() !== ownerId || row?.ownerId !== ownerId || `${ownerId}:${row.workout.id}` !== id ||
        !row.workout.rest || Date.parse(row.workout.rest.endsAt) !== expectedEnd) return false
    const rest = restEnd ? { ...row.workout.rest, endsAt: new Date(restEnd).toISOString() } : null
    await db.activeWorkout.update(ownerId, { workout: { ...row.workout, rest }, revision: (row.revision ?? 0) + 1 })
    return true
  })
}
