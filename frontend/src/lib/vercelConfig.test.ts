import { describe, expect, it } from 'vitest'
import vercelConfig from '../../vercel.json'

describe('Vercel same-origin API rewrite', () => {
  it('forwards Django URLs including trailing slashes before the SPA fallback', () => {
    const rewrites = vercelConfig.rewrites
    const api = rewrites[0]
    const fallback = rewrites[rewrites.length - 1]
    const source = new RegExp(`^${api.source}$`)
    for (const path of ['/api/health/', '/api/auth/login/', '/api/auth/refresh/', '/api/auth/logout/']) {
      expect(source.test(path)).toBe(true)
      expect(path.replace(source, api.destination)).toBe(
        `https://pomak-api.vercel.app${path}`,
      )
    }
    expect(fallback.source).toBe('/(.*)')
    expect(fallback.destination).toBe('/index.html')
  })

  it('sends a shared coach link to the server page with preview tags, before the SPA fallback', () => {
    const rewrites = vercelConfig.rewrites
    const share = rewrites.findIndex((r) => r.source === '/t/:id')
    expect(share).toBeGreaterThan(0)
    expect(share).toBeLessThan(rewrites.length - 1)
    expect(rewrites[share].destination).toBe('https://pomak-api.vercel.app/api/public/coaches/:id/share/')
    // A printed poster's code counts its visits as QR; it must match before the plain link.
    const qr = rewrites.findIndex((r) => r.source === '/t/:id/qr')
    expect(qr).toBeGreaterThan(0)
    expect(qr).toBeLessThan(share)
    expect(rewrites[qr].destination).toBe('https://pomak-api.vercel.app/api/public/coaches/:id/share/?src=qr')
  })
})
