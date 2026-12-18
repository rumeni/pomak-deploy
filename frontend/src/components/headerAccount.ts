import { createContext, type ReactNode } from 'react'

/**
 * What stands at the right of every screen's header for the person logged in (their account menu).
 * Given by the app's layout, so screens outside it (logging in) have none.
 */
export const HeaderAccount = createContext<ReactNode>(null)
