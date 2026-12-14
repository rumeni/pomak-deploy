/** Why a saved meal was not written in the diary: it was deleted, or one of its foods was. */
export class LogMealError extends Error {
  readonly reason: 'gone' | 'foodGone'
  constructor(reason: 'gone' | 'foodGone') {
    super(reason)
    this.reason = reason
  }
}
