import { useEffect, useLayoutEffect, useRef, type FormEvent, type KeyboardEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { useMediaQuery } from '../../../lib/useMediaQuery'
import { Icon } from './icons'
import { clock } from './model'
import { canRecord, useVoiceRecorder, type Recording } from './recorder'

const MAX_HEIGHT = 132

/**
 * Where a message is written: attach, the text, and the microphone, which becomes "send" as soon as
 * there is something to send. The text is 16 px, so an iPhone does not zoom in when it is tapped.
 */
export function Composer({ value, onChange, placeholder, canSend, busy, above, onSubmit, onAttach, attach, onRecorded, focusKey }: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  /** Something besides text is ready to send. */
  canSend: boolean
  busy: boolean
  /** What this message answers, changes or carries; errors. */
  above?: ReactNode
  onSubmit: () => void
  onAttach?: () => void
  /** Instead of `onAttach`: its own control (comments take only a picture). */
  attach?: ReactNode
  /** A finished voice message; none: no microphone here. */
  onRecorded?: (recording: Recording) => void
  /** Changes when the field should take the keyboard (answering, editing). */
  focusKey?: string | null
}) {
  const { t } = useTranslation()
  const field = useRef<HTMLTextAreaElement>(null)
  // On a touch keyboard Enter is a new line and the button sends; on a computer Enter sends.
  const touch = useMediaQuery('(hover: none)')
  const recorder = useVoiceRecorder(onRecorded)
  const something = canSend || !!value.trim()

  useLayoutEffect(() => {
    const el = field.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight + 2, MAX_HEIGHT)}px`
    el.style.overflowY = el.scrollHeight + 2 > MAX_HEIGHT ? 'auto' : 'hidden'
  }, [value, recorder.status])
  useEffect(() => {
    if (!focusKey) return
    const el = field.current
    el?.focus()
    el?.setSelectionRange(el.value.length, el.value.length)
  }, [focusKey])

  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    if (something && !busy) onSubmit()
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey && !touch && !event.nativeEvent.isComposing) submit(event as unknown as FormEvent)
  }
  // Tapping "send" must not take the keyboard away in the middle of a conversation.
  const keepKeyboard = { onPointerDown: (e: React.PointerEvent) => { if (document.activeElement === field.current) e.preventDefault() } }

  if (recorder.status !== 'idle') {
    return (
      <div className="flex items-center gap-2" role="group" aria-label={t('chat.voice.recording')}>
        <button type="button" onClick={recorder.cancel} aria-label={t('chat.voice.discard')} className="grid size-11 shrink-0 place-items-center rounded-full text-danger active:bg-line"><Icon name="trash" /></button>
        <div className="flex h-11 min-w-0 flex-1 items-center gap-3 rounded-full bg-card px-4 ring-1 ring-line">
          <span aria-hidden className="size-2.5 shrink-0 animate-pulse rounded-full bg-danger" />
          <span role="timer" className="shrink-0 text-sm font-semibold tabular-nums">{recorder.status === 'starting' ? t('chat.voice.starting') : clock(recorder.elapsed)}</span>
          <span aria-hidden className="flex h-6 min-w-0 flex-1 items-center justify-end gap-px overflow-hidden">
            {recorder.levels.map((level, i) => <span key={i} style={{ height: `${Math.max(10, Math.min(100, level * 220))}%` }} className="w-1 shrink-0 rounded-full bg-accent" />)}
          </span>
        </div>
        <button type="button" disabled={recorder.status !== 'recording'} onClick={() => void recorder.finish()} aria-label={t('chat.voice.send')}
          className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white disabled:opacity-50"><Icon name="send" /></button>
      </div>
    )
  }
  return (
    <form className="flex flex-col gap-2" onSubmit={submit}>
      {above}
      {recorder.error && (
        <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">
          <span className="flex-1">{t(`chat.voice.${recorder.error}`)}</span>
          <button type="button" onClick={recorder.clearError} aria-label={t('common.close')} className="-m-1 p-1"><Icon name="close" className="size-4" /></button>
        </p>
      )}
      <div className="flex items-end gap-2">
        {attach ?? (onAttach && (
          <button type="button" onClick={onAttach} aria-label={t('chat.attach.title')} className="grid size-11 shrink-0 place-items-center rounded-full bg-card ring-1 ring-line active:bg-line"><Icon name="plus" /></button>
        ))}
        <label htmlFor="coach-message" className="sr-only">{t('coach.newMessage')}</label>
        <textarea ref={field} id="coach-message" value={value} rows={1} maxLength={800} placeholder={placeholder} onKeyDown={onKeyDown}
          onChange={(e) => onChange(e.target.value)} autoCapitalize="sentences"
          className="min-h-11 min-w-0 flex-1 resize-none rounded-3xl border border-line bg-card px-4 py-2.5 text-base leading-snug outline-none focus:border-brand" />
        {something || !onRecorded || !canRecord() ? (
          <button type="submit" disabled={busy || !something} aria-label={t('coach.sendMessage')} {...keepKeyboard}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white disabled:opacity-50"><Icon name="send" /></button>
        ) : (
          <button type="button" disabled={busy} onClick={() => void recorder.start()} aria-label={t('chat.voice.record')}
            className="grid size-11 shrink-0 place-items-center rounded-full bg-brand text-white disabled:opacity-50"><Icon name="mic" /></button>
        )}
      </div>
    </form>
  )
}
