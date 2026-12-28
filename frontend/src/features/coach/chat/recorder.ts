import { useCallback, useEffect, useRef, useState } from 'react'

import { waveform } from './model'

export const MAX_RECORDING_MS = 5 * 60 * 1000
/** Shorter is a slip of the finger, not a message. */
const MIN_RECORDING_MS = 700
const SAMPLE_MS = 100
/** AAC plays on every phone, so it goes first; the rest is what older browsers can record. */
const TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus']

export interface Recording { blob: Blob; durationMs: number; waveform: number[]; name: string }
export type RecorderError = 'denied' | 'noMicrophone' | 'tooShort'

export function canRecord(): boolean {
  return typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia
}

export function recordingType(): string | undefined {
  return TYPES.find((type) => MediaRecorder.isTypeSupported(type))
}

interface Session {
  recorder: MediaRecorder
  chunks: Blob[]
  samples: number[]
  startedAt: number
  /** Stops the clock, the microphone and the loudness meter. */
  release: () => void
}

/** Records a voice message: start, then finish (hands over the recording) or cancel. At the longest length it finishes by itself. */
export function useVoiceRecorder(onRecorded: ((recording: Recording) => void) | undefined) {
  const [state, setState] = useState<{ status: 'idle' | 'starting' | 'recording'; elapsed: number; levels: number[] }>({ status: 'idle', elapsed: 0, levels: [] })
  const [error, setError] = useState<RecorderError | null>(null)
  const session = useRef<Session | null>(null)
  /** Grows with every start and cancel: a permission granted after leaving starts nothing. */
  const attempt = useRef(0)
  const latest = useRef(onRecorded)
  useEffect(() => { latest.current = onRecorded }, [onRecorded])

  const cancel = useCallback(() => {
    attempt.current += 1
    const current = session.current
    session.current = null
    if (current) {
      current.recorder.onstop = null
      if (current.recorder.state !== 'inactive') current.recorder.stop()
      current.release()
    }
    setState({ status: 'idle', elapsed: 0, levels: [] })
  }, [])
  useEffect(() => cancel, [cancel])

  async function finish(): Promise<void> {
    const current = session.current
    if (!current) return
    session.current = null
    const durationMs = Math.min(performance.now() - current.startedAt, MAX_RECORDING_MS)
    await new Promise<void>((resolve) => {
      if (current.recorder.state === 'inactive') return resolve()
      current.recorder.onstop = () => resolve()
      current.recorder.stop()
    })
    current.release()
    setState({ status: 'idle', elapsed: 0, levels: [] })
    if (durationMs < MIN_RECORDING_MS || !current.chunks.length) {
      setError('tooShort')
      return
    }
    const type = (current.recorder.mimeType || current.chunks[0].type || 'audio/webm').split(';')[0]
    latest.current?.({
      blob: new Blob(current.chunks, { type }), durationMs, waveform: waveform(current.samples),
      name: `voice.${type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm'}`,
    })
  }

  const start = async () => {
    cancel()
    setError(null)
    const mine = attempt.current
    setState({ status: 'starting', elapsed: 0, levels: [] })
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
    } catch (e) {
      if (attempt.current !== mine) return
      setError(e instanceof DOMException && e.name === 'NotAllowedError' ? 'denied' : 'noMicrophone')
      setState({ status: 'idle', elapsed: 0, levels: [] })
      return
    }
    const stopTracks = () => stream.getTracks().forEach((track) => track.stop())
    if (attempt.current !== mine) return stopTracks()
    try {
      const mimeType = recordingType()
      const recorder = new MediaRecorder(stream, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 32_000 })
      const context = new AudioContext()
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      context.createMediaStreamSource(stream).connect(analyser)
      const data = new Uint8Array(analyser.fftSize)
      const current: Session = { recorder, chunks: [], samples: [], startedAt: performance.now(), release: () => undefined }
      const timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(data)
        current.samples.push(Math.max(...data.map((v) => Math.abs(v - 128))) / 128)
        const elapsed = performance.now() - current.startedAt
        setState({ status: 'recording', elapsed, levels: current.samples.slice(-32) })
        if (elapsed >= MAX_RECORDING_MS) {
          window.clearInterval(timer)
          void finish()
        }
      }, SAMPLE_MS)
      current.release = () => {
        window.clearInterval(timer)
        stopTracks()
        void context.close().catch(() => undefined)
      }
      recorder.ondataavailable = (e) => { if (e.data.size) current.chunks.push(e.data) }
      session.current = current
      recorder.start(1000)
      setState({ status: 'recording', elapsed: 0, levels: [] })
    } catch {
      stopTracks()
      setError('noMicrophone')
      setState({ status: 'idle', elapsed: 0, levels: [] })
    }
  }

  return { ...state, error, clearError: () => setError(null), start, finish, cancel }
}
