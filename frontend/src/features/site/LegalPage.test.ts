import { describe, expect, it } from 'vitest'
import { legalDocument, LEGAL_PATHS } from './LegalPage'

describe('public legal routes', () => {
  it('recognizes both legal documents and trailing slashes', () => {
    expect(legalDocument(LEGAL_PATHS.privacy)).toBe('privacy')
    expect(legalDocument(LEGAL_PATHS.terms)).toBe('terms')
    expect(legalDocument('/privatnost/')).toBe('privacy')
    expect(legalDocument('/uslovi-koriscenja/')).toBe('terms')
  })
  it('does not intercept login, profile or other paths', () => {
    for (const path of ['/', '/prijava', '/prijava/google', '/profil', '/privatnost/other']) {
      expect(legalDocument(path)).toBeNull()
    }
  })
})
