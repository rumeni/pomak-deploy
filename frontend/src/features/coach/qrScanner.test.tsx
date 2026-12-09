// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const camera = vi.hoisted(() => ({
  open: vi.fn<() => Promise<MediaStream>>(),
  decoded: [] as (string | null)[],
  torch: false,
  torchSet: [] as boolean[],
}))

vi.mock('./qrScan', () => ({
  cameraSupported: () => true,
  openCamera: () => camera.open(),
  cameraProblem: (error: { name?: string }) => (error?.name === 'NotAllowedError' ? 'denied' : 'unavailable'),
  stopCamera: (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop()),
  torchSupported: () => camera.torch,
  setTorch: async (_stream: unknown, on: boolean) => { camera.torchSet.push(on); return true },
  createQrDecoder: async () => async () => camera.decoded.shift() ?? null,
}))
vi.mock('@capacitor/haptics', () => ({ Haptics: { vibrate: vi.fn(async () => undefined) } }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

const { QrScanner } = await import('./QrScanner')

function fakeStream() {
  const track = { stop: vi.fn(), kind: 'video' }
  return { track, stream: { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream }
}

let root: Root
let host: HTMLDivElement
const onCode = vi.fn()
const onClose = vi.fn()
const onTypeCode = vi.fn()

async function settle(rounds = 20) {
  for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
}

function mount() {
  act(() => root.render(<QrScanner onCode={onCode} onClose={onClose} onTypeCode={onTypeCode} />))
}

const button = (text: string) => [...host.querySelectorAll('button')].find((b) => b.textContent === text || b.getAttribute('aria-label') === text)

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(HTMLMediaElement.prototype, 'play', { configurable: true, value: () => Promise.resolve() })
  Object.defineProperty(HTMLMediaElement.prototype, 'readyState', { configurable: true, get: () => 4 })
  const streams = new WeakMap<object, unknown>()
  Object.defineProperty(HTMLMediaElement.prototype, 'srcObject', {
    configurable: true, get() { return streams.get(this) ?? null }, set(value) { streams.set(this, value) },
  })
  camera.decoded = []
  camera.torch = false
  camera.torchSet = []
  onCode.mockReset()
  onClose.mockReset()
  onTypeCode.mockReset()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('QR scanner', () => {
  it('reads a coach’s code by itself and turns the camera off', async () => {
    const { stream, track } = fakeStream()
    camera.open.mockResolvedValue(stream)
    camera.decoded = [null, null, 'https://pomak-web.vercel.app/povezi/ABCD-2345']
    mount()
    await settle()
    expect(onCode).toHaveBeenCalledOnce()
    expect(onCode).toHaveBeenCalledWith('ABCD2345')
    expect(track.stop).toHaveBeenCalled()
  })

  it('says when a QR code is not an invitation and keeps looking', async () => {
    const { stream } = fakeStream()
    camera.open.mockResolvedValue(stream)
    camera.decoded = ['https://restoran.rs/meni']
    mount()
    await settle(6)
    expect(host.textContent).toContain('coachSpace.join.notPomak')
    expect(onCode).not.toHaveBeenCalled()
    camera.decoded = ['ABCD2345']
    await settle()
    expect(onCode).toHaveBeenCalledWith('ABCD2345')
  })

  it('offers typing the code when the camera is not allowed', async () => {
    camera.open.mockRejectedValue(Object.assign(new Error('no'), { name: 'NotAllowedError' }))
    mount()
    await settle(4)
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('coachSpace.join.deniedTitle')
    act(() => button('coachSpace.join.typeInstead')!.click())
    expect(onTypeCode).toHaveBeenCalled()
    // Asking again is possible (after allowing it in the settings).
    const { stream } = fakeStream()
    camera.open.mockResolvedValue(stream)
    act(() => button('coachSpace.join.tryAgain')!.click())
    await settle(4)
    expect(host.querySelector('[role="alert"]')).toBeNull()
  })

  it('stops a camera that resolves after the scanner has closed', async () => {
    const { stream, track } = fakeStream()
    let resolve!: (value: MediaStream) => void
    camera.open.mockImplementationOnce(() => new Promise((r) => { resolve = r }))
    mount()
    await settle(2)
    act(() => root.unmount())
    root = createRoot(host)
    await act(async () => resolve(stream))
    expect(track.stop).toHaveBeenCalled()
    expect(onCode).not.toHaveBeenCalled()
  })

  it('a busy or missing camera is said as such', async () => {
    camera.open.mockRejectedValue(Object.assign(new Error('busy'), { name: 'NotReadableError' }))
    mount()
    await settle(4)
    expect(host.textContent).toContain('coachSpace.join.unavailableTitle')
  })

  it('switches the flash where the camera has one', async () => {
    const { stream } = fakeStream()
    camera.open.mockResolvedValue(stream)
    camera.torch = true
    mount()
    await settle(4)
    const torch = button('coachSpace.join.torchOn')!
    await act(async () => torch.click())
    expect(camera.torchSet).toEqual([true])
    expect(button('coachSpace.join.torchOff')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('releases the camera when closed', async () => {
    const { stream, track } = fakeStream()
    camera.open.mockResolvedValue(stream)
    mount()
    await settle(4)
    act(() => button('common.close')!.click())
    expect(onClose).toHaveBeenCalled()
    act(() => root.unmount())
    expect(track.stop).toHaveBeenCalled()
    root = createRoot(host)
  })

  it('releases the camera while the app is in the background', async () => {
    const { stream, track } = fakeStream()
    camera.open.mockResolvedValue(stream)
    mount()
    await settle(4)
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    expect(track.stop).toHaveBeenCalled()
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')) })
    await settle(4)
    expect(camera.open).toHaveBeenCalledTimes(2)
  })
})
