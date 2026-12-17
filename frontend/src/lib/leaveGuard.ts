import { useEffect } from 'react'

/** Pages with unsaved work right now, each with the question to ask before dropping it. */
const dirty = new Map<symbol, string>()

/** While `active`, leaving through the tab bar (tap or swipe) asks `question` first. */
export function useLeaveGuard(active: boolean, question: string): void {
  useEffect(() => {
    if (!active) return
    const id = Symbol('unsaved')
    dirty.set(id, question)
    return () => { dirty.delete(id) }
  }, [active, question])
}

/** True when nothing is unsaved, or the person agrees to drop it. */
export function mayLeave(): boolean {
  const question = [...dirty.values()].at(-1)
  return question === undefined || window.confirm(question)
}
