/**
 * Text recognition on the device (Tesseract). The engine and the language are part of the app: nothing is
 * sent anywhere. They load on first use and then work offline.
 */
import { Capacitor } from '@capacitor/core'
import type { Worker } from 'tesseract.js'

// Injected by Vite from the exact build-vendored worker, core and language bytes.
declare const __POMAK_OCR_VERSION__: string

export async function openOcr(onProgress?: (share: number) => void): Promise<Worker> {
  // Only same-origin, build-vendored OCR files: never execute CDN scripts in this app.
  const ocrBase = new URL(`${import.meta.env.BASE_URL}ocr/${__POMAK_OCR_VERSION__}/`, window.location.origin).href
  // Only for a controlled web PWA (NOT bundled Android assets): first-time offline OCR
  // should show the existing manual-entry fallback promptly, not hang on a worker load.
  if (!navigator.onLine && navigator.serviceWorker?.controller && 'caches' in window) {
    const cache = await caches.open(`pomak-ocr-${__POMAK_OCR_VERSION__}`)
    const [worker, model] = await Promise.all([
      cache.match(`${ocrBase}worker.min.js`),
      cache.match(`${ocrBase}lang/hrv.traineddata.gz`),
    ])
    if (!worker || !model) throw new Error('OCR requires one online scan before offline use')
  }
  // Only load the large Tesseract code AFTER the lightweight offline check.
  const { createWorker } = await import('tesseract.js')

  // Croatian model: Latin script with diacritics and decimal commas. The SW owns
  // language caching instead of Tesseract's unversioned IndexedDB keys.
  const pending = createWorker('hrv', 1, {
    workerPath: `${ocrBase}worker.min.js`,
    corePath: `${ocrBase}core`,
    langPath: `${ocrBase}lang`,
    workerBlobURL: false,
    cacheMethod: 'none',
    // Building an Android app unpacks every .gz among its files and drops the ending.
    gzip: Capacitor.getPlatform() !== 'android',
    logger: (m: { status: string; progress: number }) => {
      if (m.status === 'recognizing text') onProgress?.(m.progress)
    },
  })
  let expired = false
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    pending.then(async (ready) => {
      if (expired) await ready.terminate()
      return ready
    }),
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        expired = true
        reject(new Error('OCR initialization timed out'))
      }, 30_000)
    }),
  ]).finally(() => clearTimeout(timer))
}
