import { MutationCache, QueryClient, type Mutation } from '@tanstack/react-query'

import i18n from '../i18n'
import { errorMessage } from './api'
import { notify } from './toast'
import { tokens, type TokenSession } from './tokens'

/** The login each action started under: a message is for that login only. */
const startedUnder = new WeakMap<Mutation<unknown, unknown, unknown, unknown>, TokenSession>()
const stillSameLogin = (mutation: Mutation<unknown, unknown, unknown, unknown>) => {
  const session = startedUnder.get(mutation)
  return !!session && tokens.isCurrent(session)
}

/** The same text already visible on screen as an inline alert (outside the toaster). */
export function shownInView(message: string): boolean {
  if (typeof document === 'undefined') return false
  return [...document.querySelectorAll<HTMLElement>('[role="alert"]')].some((el) => {
    if (el.closest('.toaster') || el.textContent?.trim() !== message) return false
    const box = el.getBoundingClientRect()
    return box.height > 0 && box.bottom > 0 && box.top < window.innerHeight
  })
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 30_000, retry: 1 } },
    // Every action answers: a short "done" where the mutation names one, and what went wrong on any
    // failure (also when the form shows it inline, it may be scrolled away). Background work opts out.
    // A late answer after logout or a switch to another account says nothing.
    mutationCache: new MutationCache({
      onMutate: (_variables, mutation) => { startedUnder.set(mutation, tokens.session()) },
      onSuccess: (_data, _variables, _context, mutation) => {
        const success = mutation.meta?.success
        if (success && stillSameLogin(mutation)) notify('success', i18n.t(success))
      },
      onError: (error, _variables, _context, mutation) => {
        if (mutation.meta?.silent || !stillSameLogin(mutation)) return
        const message = errorMessage(error)
        // A form that shows the error itself, where the person is looking, needs no second copy.
        // Wait a moment for it to render; a message scrolled out of view still gets the toast.
        window.setTimeout(() => {
          if (stillSameLogin(mutation) && !shownInView(message)) notify('error', message)
        }, 80)
      },
    }),
  })
}
