import { useSyncExternalStore } from 'react'

export type ToastKind = 'success' | 'error' | 'info' | 'queued'
export type Toast = { id: number; kind: ToastKind; message: string; detail?: string }

/** At most this many messages at once; the oldest gives way. */
const LIMIT = 3
let toasts: Toast[] = []
let nextId = 1
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

/**
 * One short message after an action, for the whole app: "Saved", or what went wrong.
 * The same message twice in a row is shown once.
 */
export function notify(kind: ToastKind, message: string, detail?: string): void {
  if (!message) return
  if (toasts.some((t) => t.kind === kind && t.message === message && t.detail === detail)) return
  toasts = [...toasts, { id: nextId++, kind, message, detail }].slice(-LIMIT)
  emit()
}

export function dismissToast(id: number): void {
  toasts = toasts.filter((t) => t.id !== id)
  emit()
}

export function clearToasts(): void {
  toasts = []
  emit()
}

export function getToasts(): Toast[] {
  return toasts
}

export function useToasts(): Toast[] {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener) },
    getToasts,
    getToasts,
  )
}
