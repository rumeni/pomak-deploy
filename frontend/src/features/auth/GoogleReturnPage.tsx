import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { AuthLayout } from './AuthLayout'
import { takeWebReturn } from './googleClient'
import { googleExistingAccount, googleNoAccount, SIGN_UP_WITH_GOOGLE } from './googleExistingAccount'

/** Where Google's account chooser comes back to on the web: finishes the sign-in or returns the confirmation. */
export function GoogleReturnPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { loginWithGoogle } = useAuth()
  const [answer] = useState(() => takeWebReturn(window.location.hash))
  const [failure, setFailure] = useState<string | null>(null)
  const error = failure ?? (!answer.ok && !answer.cancelled ? t('auth.googleFailed') : null)
  const acted = useRef(false)

  useEffect(() => {
    // The token must not stay in the address bar or the history.
    if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname)
    if (acted.current) return
    acted.current = true
    if (!answer.ok) {
      if (answer.cancelled) navigate('/prijava', { replace: true })
      return
    }
    const { credential, nonce, purpose } = answer
    if (purpose.kind === 'confirm') {
      navigate(purpose.returnTo, { replace: true, state: { googleProof: { credential } } })
      return
    }
    // Back where a password sign-in lands: signed in, that address opens the user's own space
    // (a coach's space for a coach), not the public site that `/` shows in a browser.
    loginWithGoogle(credential, purpose.accountType, nonce)
      .then(() => navigate('/prijava', { replace: true }))
      .catch((cause: unknown) => {
        const existing = googleExistingAccount(cause)
        if (existing) {
          navigate('/prijava', { replace: true, state: { googleExistingAccount: existing } })
          return
        }
        if (googleNoAccount(cause)) {
          navigate('/registracija', { replace: true, state: SIGN_UP_WITH_GOOGLE })
          return
        }
        setFailure(errorMessage(cause))
      })
  }, [answer, loginWithGoogle, navigate])

  return (
    <AuthLayout title={t('auth.loginTitle')} fit>
      {error ? (
        <>
          <p role="alert" className="text-danger">{error}</p>
          <Link to="/prijava" replace className="mt-4 font-semibold text-brand-dark">{t('auth.googleBack')}</Link>
        </>
      ) : (
        <p aria-busy="true" className="text-muted">{t('auth.googleSigningIn')}</p>
      )}
    </AuthLayout>
  )
}
