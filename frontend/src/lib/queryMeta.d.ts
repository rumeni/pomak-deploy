import '@tanstack/react-query'

declare module '@tanstack/react-query' {
  interface Register {
    mutationMeta: {
      /** i18n key of the short message shown when the action succeeds. */
      success?: string
      /** Background work (read receipts, sync): no message on failure either. */
      silent?: boolean
    }
  }
}
