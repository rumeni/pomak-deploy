import axios from 'axios'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'

import { Button, Field, FormError } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { PendingInviteBanner } from '../coach/PendingInviteBanner'
import { AuthLayout } from './AuthLayout'
import { PasswordField } from './PasswordField'
import { LoginChallenge } from './LoginChallenge'
import { GoogleSection } from './GoogleButton'
import type { GoogleProof } from './googleClient'
import { googleExistingAccount, googleExistingAccountState, googleNoAccount, SIGN_UP_WITH_GOOGLE } from './googleExistingAccount'

export function LoginPage() {
  const { t } = useTranslation()
  const { login, loginWithGoogle } = useAuth()
  const { state } = useLocation()
  const navigate = useNavigate()
  const [existing, setExisting] = useState(() => googleExistingAccountState(state))
  const [withGoogle, setWithGoogle] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [verificationRequired, setVerificationRequired] = useState(false)
  const [verificationToken, setVerificationToken] = useState<string | null>(null)
  const [challengeEpoch, setChallengeEpoch] = useState(0)
  const sitekey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined

  const schema = useMemo(
    () =>
      z.object({
        email: z.email(t('auth.invalidEmail')),
        password: z.string().min(1, t('auth.enterPassword')),
      }),
    [t],
  )
  const { register, handleSubmit, formState, setValue } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema), defaultValues: { email: existing?.email ?? '', password: '' },
  })

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setError(null)
    try {
      await login(email, password, verificationRequired ? verificationToken ?? undefined : undefined)
    } catch (e) {
      if (verificationRequired) {
        setVerificationToken(null)
        setChallengeEpoch((value) => value + 1)
      }
      if (axios.isAxiosError(e) && e.response?.status === 429 && e.response?.data?.code === 'login_verification_required') {
        setVerificationRequired(true)
        setError(t(sitekey ? 'auth.verificationPrompt' : 'auth.verificationUnavailable'))
      } else {
        setError(errorMessage(e))
      }
    }
  })

  const google = async ({ credential }: GoogleProof) => {
    setError(null)
    setExisting(null)
    setWithGoogle(true)
    try {
      await loginWithGoogle(credential)
    } catch (e) {
      const conflict = googleExistingAccount(e)
      if (conflict) {
        setExisting(conflict)
        if (conflict.email) setValue('email', conflict.email, { shouldValidate: false })
      } else if (googleNoAccount(e)) navigate('/registracija', { state: SIGN_UP_WITH_GOOGLE })
      else setError(errorMessage(e))
    } finally {
      setWithGoogle(false)
    }
  }

  return (
    <AuthLayout title={t('auth.loginTitle')} fit>
      <PendingInviteBanner />
      {existing && (
        <div role="status" className="mb-4 rounded-xl bg-brand-soft p-4 text-sm text-ink">
          <p className="font-semibold">{t('auth.googleExistingTitle')}</p>
          <p className="mt-1">{t('auth.googleExistingText')}</p>
        </div>
      )}
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label={t('auth.email')} type="email" autoComplete="email" inputMode="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="next" {...register('email')} error={formState.errors.email?.message} />
        <PasswordField label={t('auth.password')} autoComplete="current-password" enterKeyHint="go" {...register('password')} error={formState.errors.password?.message} />
        <FormError message={error} />
        {verificationRequired && sitekey && (
          <LoginChallenge key={challengeEpoch} sitekey={sitekey} onToken={setVerificationToken} />
        )}
        {verificationRequired && (
          <button type="button" className="text-sm font-semibold text-brand-dark underline" onClick={() => {
            setVerificationRequired(false)
            setVerificationToken(null)
            setError(null)
            setChallengeEpoch((value) => value + 1)
          }}>
            {t('auth.verificationTryNormal')}
          </button>
        )}
        <Button type="submit" disabled={formState.isSubmitting || (verificationRequired && !!sitekey && !verificationToken)}>
          {formState.isSubmitting ? t('auth.loggingIn') : t('auth.login')}
        </Button>
      </form>
      <GoogleSection purpose={{ kind: 'login' }} onCredential={(proof) => void google(proof)} onError={setError} busy={withGoogle} />
      {import.meta.env.VITE_ACCOUNT_EMAIL_ENABLED === 'true' && (
        <Link to="/lozinka/zaboravljena" className="mt-4 text-center text-sm font-semibold text-brand-dark">
          {t('accountSecurity.forgotLink')}
        </Link>
      )}
      <p className="mt-6 text-center text-muted">
        {t('auth.noAccount')}{' '}
        <Link to="/registracija" className="font-semibold text-brand-dark">
          {t('auth.register')}
        </Link>
      </p>
    </AuthLayout>
  )
}
