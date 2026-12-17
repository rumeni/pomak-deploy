import { Capacitor } from '@capacitor/core'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { api } from '../../lib/api'
import { googleEnabled, nativeCredential, startWebSignIn, type GoogleProof, type GooglePurpose } from './googleClient'

/**
 * "Continue with Google". Android answers in place (`onCredential`); the web goes to Google and
 * comes back: a sign-in finishes on the return page, a confirmation returns here (see googleProof.ts).
 */
export function GoogleButton({ purpose, onCredential, onError, busy = false }: {
  purpose: GooglePurpose
  onCredential: (proof: GoogleProof) => void
  onError: (message: string) => void
  busy?: boolean
}) {
  const { t, i18n } = useTranslation()
  const [opening, setOpening] = useState(false)
  if (!googleEnabled) return null
  const open = async () => {
    setOpening(true)
    try {
      // A confirmation answers a one-time challenge the server issued for this account and action.
      const nonce = purpose.kind === 'confirm'
        ? (await api.post<{ nonce: string }>('/auth/google/challenge/', { purpose: purpose.action })).data.nonce
        : undefined
      if (!Capacitor.isNativePlatform()) {
        startWebSignIn(purpose, i18n.language, nonce)
        return
      }
      const credential = await nativeCredential(nonce)
      if (credential) onCredential({ credential })
      setOpening(false)
    } catch {
      onError(t('auth.googleFailed'))
      setOpening(false)
    }
  }
  return (
    <button type="button" onClick={() => void open()} disabled={opening || busy}
      className="flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-card px-5 font-semibold text-ink ring-1 ring-line active:scale-[.98] disabled:opacity-60">
      <svg aria-hidden viewBox="0 0 48 48" className="size-5 shrink-0">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
      </svg>
      {t(purpose.kind === 'confirm' ? 'auth.googleConfirm' : 'auth.google')}
    </button>
  )
}

/** Below a sign-in or sign-up form: "or", then the Google button. Nothing when Google is not set up. */
export function GoogleSection(props: Parameters<typeof GoogleButton>[0]) {
  const { t } = useTranslation()
  if (!googleEnabled) return null
  return (
    <div className="mt-4 flex flex-col gap-4">
      <p className="flex items-center gap-3 text-sm text-muted">
        <span aria-hidden className="h-px flex-1 bg-line" />{t('auth.or')}<span aria-hidden className="h-px flex-1 bg-line" />
      </p>
      <GoogleButton {...props} />
    </div>
  )
}
