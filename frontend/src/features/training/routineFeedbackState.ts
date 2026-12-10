export type RoutineNotice = { ownerId: string; scope: string; name: string }

export function routineFeedbackState(ownerId: string | undefined, scope: string, name: string) {
  return ownerId ? { routineFeedback: { ownerId, scope, name } } : null
}
