/**
 * Live QR scanning in the app (Android WebView, Chrome, iOS Safari): the camera stream is read
 * frame by frame on the device; nothing is photographed or uploaded. The browser's own detector
 * is used where it reads QR codes (Android), the bundled ZXing decoder elsewhere (iOS Safari).
 */

export type CameraProblem = 'denied' | 'unavailable' | 'unsupported'

export function cameraSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext !== false
}

/** The back camera when there is one; the permission prompt comes from here. */
export async function openCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  })
}

export function cameraProblem(error: unknown): CameraProblem {
  const name = error instanceof DOMException || error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'denied'
  if (name === 'TypeError') return 'unsupported'
  return 'unavailable'
}

/** Turns the camera off (the indicator goes away); safe to call twice. */
export function stopCamera(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop())
}

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean }

export function torchSupported(stream: MediaStream | null): boolean {
  const track = stream?.getVideoTracks()[0]
  const capabilities = track?.getCapabilities?.() as TorchCapabilities | undefined
  return !!capabilities?.torch
}

export async function setTorch(stream: MediaStream | null, on: boolean): Promise<boolean> {
  const track = stream?.getVideoTracks()[0]
  if (!track) return false
  try {
    await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
    return true
  } catch {
    return false
  }
}

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> }
type DetectorClass = {
  new (options: { formats: string[] }): Detector
  getSupportedFormats?: () => Promise<string[]>
}

export type QrDecoder = (video: HTMLVideoElement) => Promise<string | null>

/** Reads one frame; null when there is no QR code in it (the usual case). */
export async function createQrDecoder(): Promise<QrDecoder> {
  const Native = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector
  if (Native) {
    try {
      const formats = (await Native.getSupportedFormats?.()) ?? []
      if (formats.includes('qr_code')) {
        const detector = new Native({ formats: ['qr_code'] })
        return async (video) => {
          const found = await detector.detect(video)
          return found[0]?.rawValue ?? null
        }
      }
    } catch {
      // Fall back to ZXing below.
    }
  }
  const zxing = await import('@zxing/library')
  const reader = new zxing.QRCodeReader()
  const hints = new Map([[zxing.DecodeHintType.TRY_HARDER, true]])
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d', { willReadFrequently: true })
  return async (video) => {
    if (!context || !video.videoWidth) return null
    // The middle square (where the frame is drawn), at most 720 px: fast enough on old phones.
    const side = Math.min(video.videoWidth, video.videoHeight)
    const size = Math.min(side, 720)
    canvas.width = size
    canvas.height = size
    context.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size)
    try {
      const bitmap = new zxing.BinaryBitmap(new zxing.HybridBinarizer(new zxing.HTMLCanvasElementLuminanceSource(canvas)))
      return reader.decode(bitmap, hints).getText()
    } catch {
      return null
    } finally {
      reader.reset()
    }
  }
}
