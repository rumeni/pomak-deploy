import { describe, expect, it } from 'vitest'
import { fromGoogleLogin, googleExistingAccount, googleExistingAccountState, googleNoAccount, SIGN_UP_WITH_GOOGLE } from './googleExistingAccount'

const conflict = (status: number, data: unknown) => ({ isAxiosError: true, response: { status, data } })

describe('existing Google account sign-in', () => {
  it('recognizes only the verified Google conflict and keeps the address for login', () => {
    expect(googleExistingAccount(conflict(409, { code: 'google_not_linked', email: 'ana@gmail.com' }))).toEqual({ email: 'ana@gmail.com' })
    expect(googleExistingAccount(conflict(409, { code: 'google_not_linked' }))).toEqual({})
    expect(googleExistingAccount(conflict(401, { code: 'google_not_linked' }))).toBeNull()
    expect(googleExistingAccount(conflict(409, { code: 'already_registered' }))).toBeNull()
    expect(googleExistingAccount(new Error('google_not_linked'))).toBeNull()
  })

  it('sends a new Google account to sign-up, where the kind of account is chosen', () => {
    expect(googleNoAccount(conflict(409, { code: 'google_no_account' }))).toBe(true)
    expect(googleNoAccount(conflict(409, { code: 'google_not_linked' }))).toBe(false)
    expect([fromGoogleLogin(SIGN_UP_WITH_GOOGLE), fromGoogleLogin(null), fromGoogleLogin({ googleNoAccount: 'x' })]).toEqual([true, false, false])
  })

  it('reads the login hint without carrying credentials or other state', () => {
    expect(googleExistingAccountState({ googleExistingAccount: { email: 'ana@gmail.com', credential: 'secret' } })).toEqual({ email: 'ana@gmail.com' })
    expect(googleExistingAccountState({ googleExistingAccount: {} })).toEqual({})
    expect(googleExistingAccountState(null)).toBeNull()
    expect(googleExistingAccountState({ googleExistingAccount: false })).toBeNull()
  })
})
