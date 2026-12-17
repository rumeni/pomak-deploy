import { useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'

import { Button, Card, Field, FormError, ScreenHeader } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { GoogleButton } from './GoogleButton'
import { useGoogleProof } from './googleProof'

/**
 * Connecting Google to an account that has a password. Both sides prove themselves: a Google
 * sign-in made for this link, then the account's password. Google sign-in never takes over an
 * account just because the email matches.
 */
export function LinkGooglePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { me } = useAuth()
  const { pathname } = useLocation()
  const returned = useGoogleProof()
  const [proof, setProof] = useState(returned)
  const [password, setPassword] = useState('')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const linked = me?.google_email

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!proof) return
    setPending(true)
    setError(null)
    try {
      await api.post('/auth/google/link/', { google_credential: proof.credential, password })
      setPassword('')
      setProof(null)
      await queryClient.invalidateQueries({ queryKey: ['me'] })
    } catch (cause) {
      setError(errorMessage(cause))
      // The Google answer was used up (or refused): the next try starts with Google again.
      setProof(null)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('googleLink.title')} onBack={() => navigate('/profil')} />
      <div className="mx-auto flex max-w-xl flex-col gap-4 p-4">
        {linked ? (
          <Card>
            <p className="font-semibold">{t('googleLink.linked')}</p>
            <p className="mt-1 text-sm text-muted">{linked}</p>
            <p className="mt-2 text-sm text-muted">{t('googleLink.linkedText')}</p>
          </Card>
        ) : !proof ? (
          <>
            <p className="text-sm">{t('googleLink.intro')}</p>
            <FormError message={error} />
            <GoogleButton purpose={{ kind: 'confirm', action: 'link', returnTo: pathname }} onError={setError} onCredential={setProof} />
          </>
        ) : (
          <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
            <p className="text-sm">{t('googleLink.password')}</p>
            <Field name="password" type="password" autoComplete="current-password" label={t('accountSecurity.oldPassword')} value={password} onChange={(event) => setPassword(event.target.value)} />
            <FormError message={error} />
            <Button disabled={pending || password.length === 0}>{pending ? t('common.saving') : t('googleLink.confirm')}</Button>
          </form>
        )}
      </div>
    </div>
  )
}
