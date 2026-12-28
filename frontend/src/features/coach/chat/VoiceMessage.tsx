import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { getFormatLocale } from '../../../lib/format'
import { usePictureUrl } from '../pictures'
import { Icon } from './icons'
import { clock, nextSpeed, type MessageFile } from './model'

/** One voice at a time: starting one pauses the other. */
let playing: HTMLAudioElement | null = null
/** The speed chosen last holds for the next voice messages too. */
let lastSpeed = 1

/** A voice message: play, pause, move along it, and 1×, 1.5× or 2×. */
export function VoiceMessage({ file }: { file: MessageFile }) {
  const { t } = useTranslation()
  const box = useRef<HTMLDivElement>(null)
  const audio = useRef<HTMLAudioElement>(null)
  // Fetched once it is on screen, so playing starts at the tap (iPhone allows it only then).
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  const { url, failed } = usePictureUrl(seen ? `/coach/files/${file.id}/` : null, 90_000)
  const [active, setActive] = useState(false)
  const [broken, setBroken] = useState(false)
  const [position, setPosition] = useState(0)
  const [speed, setSpeed] = useState(1)
  const duration = Math.max(file.duration_ms ?? 0, 1)

  useEffect(() => {
    if (seen || !box.current) return
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setSeen(true) })
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [seen])
  // The player exists only once the recording is fetched, so this follows `url`: leaving the
  // conversation or deleting the message stops the voice too.
  useEffect(() => {
    const element = audio.current
    if (!element) return
    return () => {
      element.pause()
      if (playing === element) playing = null
    }
  }, [url])

  const toggle = () => {
    const element = audio.current
    if (!element || !url) return
    if (!element.paused) return element.pause()
    if (playing && playing !== element) playing.pause()
    playing = element
    element.playbackRate = lastSpeed
    setSpeed(lastSpeed)
    if (position >= duration) element.currentTime = 0
    void element.play().catch((e: unknown) => {
      if (!(e instanceof DOMException) || (e.name !== 'AbortError' && e.name !== 'NotAllowedError')) setBroken(true)
    })
  }
  const changeSpeed = () => {
    lastSpeed = nextSpeed(speed)
    setSpeed(lastSpeed)
    if (audio.current) audio.current.playbackRate = lastSpeed
  }
  const seek = (ms: number) => {
    setPosition(ms)
    if (audio.current) audio.current.currentTime = ms / 1000
  }
  const bars = file.waveform.length ? file.waveform : Array.from({ length: 32 }, () => 30)

  if (failed || broken) return <p className="text-sm text-muted">{t('chat.voice.unavailable')}</p>
  return (
    <div ref={box} className="flex w-[min(15.5rem,62vw)] items-center gap-2.5">
      <button type="button" onClick={toggle} disabled={!url} aria-label={t(active ? 'chat.voice.pause' : 'chat.voice.play')}
        className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white disabled:opacity-50">
        <Icon name={active ? 'pause' : 'play'} />
      </button>
      <div className="min-w-0 flex-1">
        <div className="relative flex h-8 items-center gap-px">
          {bars.map((bar, i) => (
            <span key={i} aria-hidden style={{ height: `${Math.max(10, bar)}%` }}
              className={`min-w-0 flex-1 rounded-full ${i / bars.length < position / duration ? 'bg-accent' : 'bg-muted/45'}`} />
          ))}
          <input type="range" min={0} max={duration} step={100} value={Math.min(position, duration)} disabled={!url}
            onChange={(e) => seek(Number(e.target.value))} aria-label={t('chat.voice.position')} aria-valuetext={clock(position)}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </div>
        <span className="block text-xs tabular-nums text-muted">{clock(active || position ? position : duration)}</span>
      </div>
      <button type="button" onClick={changeSpeed} aria-label={t('chat.voice.speed', { speed: speed.toLocaleString(getFormatLocale()) })}
        className="min-h-9 min-w-11 shrink-0 rounded-full bg-card px-2 leading-none ring-1 ring-line active:bg-line">
        <span className="text-xs font-bold tabular-nums">{speed.toLocaleString(getFormatLocale())}×</span>
      </button>
      {url && (
        <audio ref={audio} src={url} preload="auto" onPlay={() => setActive(true)} onPause={() => setActive(false)}
          onTimeUpdate={(e) => setPosition(e.currentTarget.currentTime * 1000)}
          onEnded={() => { setActive(false); setPosition(0) }} onError={() => setBroken(true)} />
      )}
    </div>
  )
}
