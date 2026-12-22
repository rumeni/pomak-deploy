import { describe, expect, it } from 'vitest'
import { notificationProblem, type WorkoutNotificationStatus } from './nativeWorkoutNotification'

const ready: WorkoutNotificationStatus = {
  appEnabled: true, importance: 3, hidden: false, posted: true,
  supportsPromotion: false, promotionAllowed: false,
}

describe('workout lock-screen notification diagnostics', () => {
  it('distinguishes app permission, category block, hidden and silent notifications', () => {
    expect(notificationProblem({ ...ready, appEnabled: false }, true)).toBe('workout.noticePermissionOff')
    expect(notificationProblem({ ...ready, importance: 0 }, true)).toBe('workout.noticeChannelHidden')
    expect(notificationProblem({ ...ready, hidden: true }, true)).toBe('workout.noticeChannelHidden')
    expect(notificationProblem({ ...ready, importance: 2 }, true)).toBe('workout.noticeChannelSilent')
  })
  it('does not require a posted notification when viewing settings outside a workout', () => {
    expect(notificationProblem({ ...ready, posted: false }, false)).toBeNull()
    expect(notificationProblem({ ...ready, posted: false }, true)).toBe('workout.noticeNotPosted')
    expect(notificationProblem(ready, true)).toBeNull()
  })
})
