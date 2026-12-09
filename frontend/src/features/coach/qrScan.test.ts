// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { cameraProblem, cameraSupported, createQrDecoder, setTorch, torchSupported } from './qrScan'
import { inviteLink, normalizeInviteCode, qrModules } from './workspace'

afterEach(() => {
  delete (globalThis as { BarcodeDetector?: unknown }).BarcodeDetector
})

describe('camera problems', () => {
  it('tell a refusal from a missing or busy camera', () => {
    expect(cameraProblem(new DOMException('x', 'NotAllowedError'))).toBe('denied')
    expect(cameraProblem(new DOMException('x', 'SecurityError'))).toBe('denied')
    expect(cameraProblem(new DOMException('x', 'NotFoundError'))).toBe('unavailable')
    expect(cameraProblem(new DOMException('x', 'NotReadableError'))).toBe('unavailable')
    expect(cameraProblem(new TypeError('no constraints'))).toBe('unsupported')
  })

  it('no camera API means no scanning (code entry instead)', () => {
    const devices = navigator.mediaDevices
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: undefined })
    expect(cameraSupported()).toBe(false)
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: devices })
  })
})

describe('flash', () => {
  const stream = (capabilities: object, apply = vi.fn(async () => undefined)) => {
    const track = { getCapabilities: () => capabilities, applyConstraints: apply }
    return { stream: { getVideoTracks: () => [track] } as unknown as MediaStream, apply }
  }

  it('is offered only where the camera has one', async () => {
    expect(torchSupported(stream({ torch: true }).stream)).toBe(true)
    expect(torchSupported(stream({}).stream)).toBe(false)
    expect(torchSupported(null)).toBe(false)
    const { stream: withTorch, apply } = stream({ torch: true })
    expect(await setTorch(withTorch, true)).toBe(true)
    expect(apply).toHaveBeenCalledWith({ advanced: [{ torch: true }] })
    expect(await setTorch(stream({}, vi.fn(async () => { throw new Error('no') })).stream, true)).toBe(false)
  })
})

describe('reading QR codes', () => {
  it('uses the phone’s own detector where it reads QR codes', async () => {
    const detect = vi.fn(async () => [{ rawValue: 'https://pomak-web.vercel.app/povezi/ABCD2345' }])
    ;(globalThis as { BarcodeDetector?: unknown }).BarcodeDetector = Object.assign(
      class { detect = detect },
      { getSupportedFormats: async () => ['qr_code', 'ean_13'] },
    )
    const decode = await createQrDecoder()
    expect(await decode(document.createElement('video'))).toBe('https://pomak-web.vercel.app/povezi/ABCD2345')
    expect(detect).toHaveBeenCalled()
  })

  it('what the coach shows is what the bundled decoder reads (iOS Safari path)', async () => {
    const link = inviteLink('https://pomak-web.vercel.app', 'ABCD2345')
    const modules = await qrModules(link)
    // Draw it like a screen: 4 px per module, white quiet zone of 4 modules.
    const scale = 4
    const side = (modules.length + 8) * scale
    const pixels = new Uint8ClampedArray(side * side).fill(255)
    modules.forEach((row, y) => row.forEach((dark, x) => {
      if (!dark) return
      for (let dy = 0; dy < scale; dy++) {
        for (let dx = 0; dx < scale; dx++) pixels[((y + 4) * scale + dy) * side + (x + 4) * scale + dx] = 0
      }
    }))
    const zxing = await import('@zxing/library')
    const source = new zxing.RGBLuminanceSource(pixels, side, side)
    const text = new zxing.QRCodeReader().decode(new zxing.BinaryBitmap(new zxing.HybridBinarizer(source))).getText()
    expect(text).toBe(link)
    expect(normalizeInviteCode(text)).toBe('ABCD2345')
  })
})
