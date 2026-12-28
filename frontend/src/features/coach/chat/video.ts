export const MAX_FILE_BYTES = 4 * 1024 * 1024
export const MAX_VIDEO_SECONDS = 60
/** Below the limit, with room for the sound and the file's own overhead. */
const TARGET_BITS = MAX_FILE_BYTES * 8 * 0.82
const MAX_SIDE = 854
const TYPES = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']

/** `message` is a translation key. */
export class VideoError extends Error {}
export interface PreparedVideo { blob: Blob; name: string; durationMs: number; poster: Blob | null }

function once(target: EventTarget, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    target.addEventListener(event, () => resolve(), { once: true })
    target.addEventListener('error', () => reject(new VideoError('chat.video.unreadable')), { once: true })
  })
}

/** Video bitrate that keeps a clip of this length under the limit: never more than looks better. */
export function videoBitrate(seconds: number): number {
  return Math.round(Math.min(2_500_000, Math.max(250_000, TARGET_BITS / Math.max(1, seconds) - 48_000)))
}

/**
 * Whether the file can go as it is: small enough, and in the format every phone plays. iPhone's own
 * format (HEVC, .mov) does not play on many Android phones, so it is converted.
 */
export async function playsEverywhere(file: Blob): Promise<boolean> {
  if (file.size > MAX_FILE_BYTES || file.type !== 'video/mp4') return false
  const text = new TextDecoder('latin1').decode(await file.arrayBuffer())
  return text.slice(4, 8) === 'ftyp' && text.slice(8, 12) !== 'qt  ' && text.includes('avc1')
}

async function still(video: HTMLVideoElement): Promise<Blob | null> {
  const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(2, Math.round(video.videoWidth * scale))
  canvas.height = Math.max(2, Math.round(video.videoHeight * scale))
  canvas.getContext('2d')?.drawImage(video, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.7))
}

/**
 * Makes a phone's video small enough to send: it is played once into a smaller recording, so it
 * takes as long as the video lasts. `onProgress` gets 0 to 1.
 */
export async function prepareVideo(file: File, onProgress: (done: number) => void, signal: AbortSignal): Promise<PreparedVideo> {
  if (!file.type.startsWith('video/')) throw new VideoError('chat.video.notVideo')
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.playsInline = true
  video.preload = 'auto'
  video.src = url
  let audio: AudioContext | null = null
  try {
    await once(video, 'loadeddata')
    if (!Number.isFinite(video.duration)) {
      // A recording without its length written in: seeking far past the end finds it.
      video.currentTime = 1e7
      await once(video, 'seeked')
      video.currentTime = 0
      await once(video, 'seeked')
    }
    const seconds = video.duration
    if (!video.videoWidth || !Number.isFinite(seconds)) throw new VideoError('chat.video.unreadable')
    if (seconds > MAX_VIDEO_SECONDS + 0.5) throw new VideoError('chat.video.tooLong')
    // A moment in: the very first frame is often black.
    video.currentTime = Math.min(0.3, seconds / 2)
    await once(video, 'seeked')
    const poster = await still(video)
    const durationMs = seconds * 1000
    if (await playsEverywhere(file)) return { blob: file, name: 'video.mp4', durationMs, poster }

    const canvas = document.createElement('canvas')
    const mimeType = typeof MediaRecorder !== 'undefined' && 'captureStream' in canvas ? TYPES.find((type) => MediaRecorder.isTypeSupported(type)) : undefined
    if (!mimeType) {
      if (file.size <= MAX_FILE_BYTES) return { blob: file, name: file.name, durationMs, poster }
      throw new VideoError('chat.video.tooLarge')
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(video.videoWidth, video.videoHeight))
    // Encoders want even sides.
    canvas.width = Math.round(video.videoWidth * scale / 2) * 2
    canvas.height = Math.round(video.videoHeight * scale / 2) * 2
    const context = canvas.getContext('2d')
    if (!context) throw new VideoError('chat.video.unreadable')
    const stream = canvas.captureStream(30)
    try {
      // Through the audio graph the sound is recorded without being played aloud.
      audio = new AudioContext()
      const out = audio.createMediaStreamDestination()
      audio.createMediaElementSource(video).connect(out)
      out.stream.getAudioTracks().forEach((track) => stream.addTrack(track))
    } catch {
      video.muted = true
    }
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: videoBitrate(seconds), audioBitsPerSecond: 48_000 })
    const chunks: Blob[] = []
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    video.currentTime = 0
    await once(video, 'seeked')
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    let frame = 0
    const draw = () => {
      context.drawImage(video, 0, 0, canvas.width, canvas.height)
      onProgress(Math.min(1, video.currentTime / seconds))
      frame = requestAnimationFrame(draw)
    }
    recorder.start(500)
    try {
      await video.play().catch((e: unknown) => {
        // iPhone may not let sound start this long after the tap: better a silent video than none.
        if (!(e instanceof DOMException) || e.name !== 'NotAllowedError') throw e
        video.muted = true
        return video.play()
      })
      draw()
      await new Promise<void>((resolve, reject) => {
        video.addEventListener('ended', () => resolve(), { once: true })
        video.addEventListener('error', () => reject(new VideoError('chat.video.unreadable')), { once: true })
        signal.addEventListener('abort', () => reject(new DOMException('cancelled', 'AbortError')), { once: true })
      })
    } finally {
      cancelAnimationFrame(frame)
      video.pause()
      if (recorder.state !== 'inactive') {
        const stopped = once(recorder, 'stop')
        recorder.stop()
        await stopped
      }
      stream.getTracks().forEach((track) => track.stop())
    }
    const type = mimeType.split(';')[0]
    const blob = new Blob(chunks, { type })
    if (!blob.size) throw new VideoError('chat.video.unreadable')
    if (blob.size > MAX_FILE_BYTES) throw new VideoError('chat.video.tooLarge')
    return { blob, name: type === 'video/mp4' ? 'video.mp4' : 'video.webm', durationMs, poster }
  } finally {
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
    void audio?.close().catch(() => undefined)
  }
}
