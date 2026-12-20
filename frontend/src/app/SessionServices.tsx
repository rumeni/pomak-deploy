import { useOutboxSync } from '../features/workout/sync'
import { useNativeWorkoutNotification } from '../features/workout/nativeWorkoutNotification'
import { useWebWorkoutFeedback } from '../features/workout/webRestFeedback'

/** Account-wide services, independent of which route the user is viewing. */
export function SessionServices({ ownerId, authPending }: { ownerId?: string; authPending: boolean }) {
  useOutboxSync(ownerId)
  useNativeWorkoutNotification(ownerId, authPending)
  useWebWorkoutFeedback(ownerId, authPending)
  return null
}
