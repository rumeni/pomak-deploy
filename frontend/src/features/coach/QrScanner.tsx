import { Capacitor } from '@capacitor/core'
import { Haptics } from '@capacitor/haptics'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useFocusTrap } from '../../lib/focusTrap'
import {
  cameraProblem, cameraSupported, createQrDecoder, openCamera, setTorch, stopCamera, torchSupported,
  type CameraProblem,
} from './qrScan'
import { normalizeInviteCode } from './workspace'

/** A frame every ~150 ms: quick to recognise, light on the battery. */
const FRAME_MS = 150

type State = 'starting' | 'scanning' | CameraProblem

/**
 * Full-screen camera that recognises a coach's QR code by itself (no photo to take). Stops the
 * camera as soon as a code is read, when closed, and while the app is in the background.
 */
export function QrScanner({ onCode, onClose, onTypeCode }: {
  onCode: (code: string) => void
  onClose: () => void
  onTypeCode: () => void
}) {
  const { t } = useTranslation()
  const root = useRef<HTMLDivElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const [state, setState] = useState<State>(cameraSupported() ? 'starting' : 'unsupported')
  const [attempt, setAttempt] = useState(0)
  const [torch, setTorchState] = useState<'none' | 'off' | 'on'>('none')
  const [foreign, setForeign] = useState(false)
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden')
  const done = useRef(false)
  const handlers = useRef({ onCode })
  useFocusTrap(root)

  useEffect(() => {
    handlers.current = { onCode }
  }, [onCode])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    const onVisibility = () => setVisible(document.visibilityState !== 'hidden')
    window.addEventListener('keydown', onKey)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [onClose])

  useEffect(() => {
    if (!cameraSupported() || !visible) return
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    let foreignTimer: ReturnType<typeof setTimeout> | undefined
    const stop = () => {
      alive = false
      clearTimeout(timer)
      clearTimeout(foreignTimer)
      stopCamera(stream.current)
      stream.current = null
    }

    void (async () => {
      try {
        const camera = await openCamera()
        if (!alive) return stopCamera(camera)
        stream.current = camera
        const element = video.current
        if (!element) return stop()
        element.srcObject = camera
        await element.play().catch(() => undefined)
        if (!alive) return
        setTorchState(torchSupported(camera) ? 'off' : 'none')
        setState('scanning')
        const decode = await createQrDecoder()
        if (!alive) return
        const tick = async () => {
          if (!alive || done.current) return
          let text: string | null = null
          try {
            if (element.readyState >= 2) text = await decode(element)
          } catch {
            text = null
          }
          if (!alive || done.current) return
          if (text) {
            const code = normalizeInviteCode(text)
            if (code) {
              done.current = true
              stop()
              void feedback()
              handlers.current.onCode(code)
              return
            }
            // Some other QR code (a menu, a website): say so and keep looking.
            setForeign(true)
            clearTimeout(foreignTimer)
            foreignTimer = setTimeout(() => setForeign(false), 2500)
          }
          timer = setTimeout(() => void tick(), FRAME_MS)
        }
        void tick()
      } catch (error) {
        if (alive) setState(cameraProblem(error))
        stop()
      }
    })()
    return stop
  }, [attempt, visible])

  const retry = useCallback(() => {
    setState(cameraSupported() ? 'starting' : 'unsupported')
    setAttempt((n) => n + 1)
  }, [])

  const toggleTorch = async () => {
    const next = torch !== 'on'
    const current = stream.current
    if (await setTorch(current, next) && current && stream.current === current) setTorchState(next ? 'on' : 'off')
  }

  const problem = state === 'denied' || state === 'unavailable' || state === 'unsupported'

  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={t('coachSpace.join.scannerTitle')}
      className="fixed inset-0 z-[60] flex flex-col bg-black text-white">
      <video ref={video} playsInline muted autoPlay aria-hidden
        className={`absolute inset-0 size-full object-cover ${state === 'scanning' ? '' : 'opacity-0'}`} />

      <div className="pt-safe relative z-10 flex items-center justify-between gap-3 px-3 py-2">
        <button type="button" onClick={onClose} aria-label={t('common.close')}
          className="flex size-12 items-center justify-center rounded-full bg-black/45 text-xl backdrop-blur active:bg-black/70">✕</button>
        <h2 className="truncate text-base font-semibold drop-shadow">{t('coachSpace.join.scannerTitle')}</h2>
        {torch !== 'none' ? (
          <button type="button" onClick={() => void toggleTorch()} aria-pressed={torch === 'on'}
            aria-label={t(torch === 'on' ? 'coachSpace.join.torchOff' : 'coachSpace.join.torchOn')}
            className={`flex size-12 items-center justify-center rounded-full backdrop-blur ${torch === 'on' ? 'bg-white text-black' : 'bg-black/45 active:bg-black/70'}`}>
            <TorchIcon />
          </button>
        ) : <span className="size-12" aria-hidden />}
      </div>

      {problem ? (
        <div className="relative z-10 flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center" role="alert">
          <span className="flex size-16 items-center justify-center rounded-full bg-white/10" aria-hidden><CameraOffIcon /></span>
          <p className="text-xl font-bold">{t(`coachSpace.join.${state}Title`)}</p>
          <p className="max-w-sm text-white/80">{t(`coachSpace.join.${state}Text`)}</p>
          <div className="mt-3 flex w-full max-w-xs flex-col gap-2">
            <button type="button" onClick={onTypeCode} className="min-h-12 rounded-2xl bg-white px-4 font-semibold text-black">{t('coachSpace.join.typeInstead')}</button>
            {state !== 'unsupported' && (
              <button type="button" onClick={retry} className="min-h-12 rounded-2xl border border-white/40 px-4 font-semibold">{t('coachSpace.join.tryAgain')}</button>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="relative z-10 flex flex-1 items-center justify-center">
            {/* The frame: everything around it is dimmed. */}
            <div className="relative aspect-square w-[min(72vw,300px)] rounded-3xl shadow-[0_0_0_200vmax_rgba(0,0,0,0.55)]" aria-hidden>
              {(['left-0 top-0 border-l-4 border-t-4 rounded-tl-3xl', 'right-0 top-0 border-r-4 border-t-4 rounded-tr-3xl',
                'left-0 bottom-0 border-l-4 border-b-4 rounded-bl-3xl', 'right-0 bottom-0 border-r-4 border-b-4 rounded-br-3xl'] as const).map((corner) => (
                <span key={corner} className={`absolute size-10 border-accent ${corner}`} />
              ))}
              {state === 'scanning' && <span className="qr-scan-line absolute inset-x-4 top-4 h-0.5 rounded-full bg-accent/90" />}
              {state === 'starting' && (
                <span className="absolute inset-0 flex items-center justify-center text-sm text-white/80">{t('coachSpace.join.starting')}</span>
              )}
            </div>
          </div>
          <div className="pb-safe relative z-10 flex flex-col items-center gap-3 px-6 pb-6 text-center">
            <p role="status" aria-live="polite" className={`min-h-6 rounded-full px-3 py-1 text-sm ${foreign ? 'bg-danger text-white' : 'text-white/90'}`}>
              {foreign ? t('coachSpace.join.notPomak') : t('coachSpace.join.scannerHint')}
            </p>
            <button type="button" onClick={onTypeCode} className="min-h-12 rounded-2xl bg-white/15 px-5 font-semibold backdrop-blur active:bg-white/25">
              {t('coachSpace.join.typeInstead')}
            </button>
          </div>
        </>
      )}
    </div>
  )
}

async function feedback() {
  if (Capacitor.isNativePlatform()) await Haptics.vibrate({ duration: 40 }).catch(() => undefined)
  else navigator.vibrate?.(40)
}

function TorchIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M8 2h8l-1 6H9L8 2Z" /><path d="M9 8v4l-1 3v7h8v-7l-1-3V8" /><path d="M12 14v2" />
    </svg>
  )
}

function CameraOffIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m2 2 20 20" /><path d="M7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h14" /><path d="M9.5 4h5L17 7h3a2 2 0 0 1 2 2v7.5" /><path d="M14.1 14.1a3 3 0 0 1-4.2-4.2" />
    </svg>
  )
}
