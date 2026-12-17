import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate } from 'react-router-dom'

import { Button, Field, FormError, ScreenHeader } from '../../components/ui'
import { api, errorMessage } from '../../lib/api'
import { useAuth } from '../../lib/auth'
import { clearLocalData } from '../workout/localData'
import { forgetLanguagePreference } from '../../lib/languagePreference'
import { GoogleButton } from './GoogleButton'
import type { GoogleProof } from './googleClient'
import { useGoogleProof } from './googleProof'

/** Trajno brisanje naloga, uz lozinku. Pre toga predlaže izvoz podataka. */
export function DeleteAccountPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { me, logout } = useAuth()
  const { pathname } = useLocation()
  const [password, setPassword] = useState('')
  const [googleError, setGoogleError] = useState<string | null>(null)
  // An account made with Google has no password: deleting it is confirmed with Google instead.
  const withGoogle = me?.has_password === false
  const returned = useGoogleProof()

  const remove = useMutation({
    mutationFn: async (proof?: GoogleProof) =>
      api.post('/auth/me/delete/', proof ? { google_credential: proof.credential, google_nonce: proof.nonce } : { password }),
    onSuccess: async () => {
      try {
        if (me) {
          await clearLocalData(me.id, true)
          forgetLanguagePreference(me.id)
        }
      } finally {
        // The server already deleted this account. A blocked IndexedDB must
        // never leave an authenticated, unusable session on this device.
        logout()
      }
    },
  })

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (withGoogle || !window.confirm(t('deleteAccount.confirm'))) return
    remove.mutate(undefined)
  }
  const confirmWithGoogle = (proof: GoogleProof) => {
    setGoogleError(null)
    if (window.confirm(t('deleteAccount.confirm'))) remove.mutate(proof)
  }
  // Back from Google on the web: ask the last time, once.
  const asked = useRef(false)
  useEffect(() => {
    if (!returned || asked.current) return
    asked.current = true
    confirmWithGoogle(returned)
  })

  const items = ['workouts', 'diary', 'body', 'library', 'account'] as const
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('deleteAccount.title')} onBack={() => navigate(-1)} />
      <form className="mx-auto flex max-w-xl flex-col gap-4 p-4" onSubmit={onSubmit} noValidate>
        <p>{t('deleteAccount.intro')}</p>
        <ul className="flex list-disc flex-col gap-1 pl-6 text-sm text-muted">
          {items.map((i) => (
            <li key={i}>{t(`deleteAccount.item_${i}`)}</li>
          ))}
        </ul>
        <p className="rounded-xl bg-brand-soft p-3 text-sm text-brand-dark">{t('deleteAccount.exportFirst')}</p>
        {withGoogle ? (
          <>
            <p className="text-sm">{t('deleteAccount.withGoogle')}</p>
            <FormError message={googleError ?? (remove.isError ? errorMessage(remove.error) : null)} />
            <GoogleButton purpose={{ kind: 'confirm', returnTo: pathname }} busy={remove.isPending} onError={setGoogleError} onCredential={confirmWithGoogle} />
          </>
        ) : (
          <>
            <Field
              label={t('deleteAccount.password')}
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <FormError message={remove.isError ? errorMessage(remove.error) : null} />
            <Button type="submit" variant="danger" disabled={!password || remove.isPending}>
              {remove.isPending ? t('deleteAccount.deleting') : t('deleteAccount.submit')}
            </Button>
          </>
        )}
      </form>
    </div>
  )
}
