import { beforeEach, describe, expect, it, vi } from 'vitest'

const { post, revokePendingWebLogout, pendingWebLogout, completeWebLogout, set } = vi.hoisted(() => ({
  post: vi.fn(),
  revokePendingWebLogout: vi.fn(),
  pendingWebLogout: vi.fn(),
  completeWebLogout: vi.fn(),
  set: vi.fn(),
}))

vi.mock('./api', () => ({ api: { post }, revokePendingWebLogout }))
vi.mock('./tokens', () => ({ tokens: { pendingWebLogout, completeWebLogout, set } }))
vi.mock('../i18n', () => ({ default: { language: 'en' }, toServerLanguage: (language: string) => language }))

import { performGoogleLogin } from './googleLogin'

beforeEach(() => {
  vi.resetAllMocks()
  pendingWebLogout.mockReturnValue(null)
  post.mockResolvedValue({ data: { access: 'access', refresh: 'refresh', created: true } })
})

describe('sign in with Google', () => {
  it('sends the Google token with the chosen account type and keeps the session', async () => {
    await performGoogleLogin('google-id-token', 'coach')
    expect(post).toHaveBeenCalledWith('/auth/google/', { credential: 'google-id-token', account_type: 'coach', language: 'en' })
    expect(set).toHaveBeenCalledWith('access', 'refresh')
  })

  it('only signs in to an existing account when no kind of account was chosen', async () => {
    await performGoogleLogin('google-id-token')
    expect(post).toHaveBeenCalledWith('/auth/google/', { credential: 'google-id-token', existing_only: true, language: 'en' })
  })

  it('keeps a pending logout and publishes no session when Google sign-in fails', async () => {
    pendingWebLogout.mockReturnValue('old-marker')
    post.mockRejectedValue(new Error('rejected'))
    await expect(performGoogleLogin('bad')).rejects.toThrow('rejected')
    expect(completeWebLogout).not.toHaveBeenCalled()
    expect(set).not.toHaveBeenCalled()
  })
})
