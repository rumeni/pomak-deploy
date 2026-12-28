import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { api } from '../../../lib/api'
import { useCloseOnBack } from '../../../lib/backNavigation'
import { getFormatLocale } from '../../../lib/format'
import { saveFile } from '../../../lib/saveFile'
import { notify } from '../../../lib/toast'
import { usePictureUrl } from '../pictures'
import { Icon } from './icons'
import { clock, fileSize, type MessageFile } from './model'

/** A video: its still with a play button; the video itself is fetched only when opened. */
export function VideoMessage({ file, square = false }: { file: MessageFile; square?: boolean }) {
  const { t } = useTranslation()
  const poster = usePictureUrl(`/coach/files/${file.id}/poster/`)
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-label={t('chat.video.open')}
        className={`relative block overflow-hidden rounded-xl bg-[var(--color-dark-panel)] ${square ? 'aspect-square w-full' : 'min-h-32 w-56 max-w-full'}`}>
        {poster.url && <img src={poster.url} alt="" className={square ? 'size-full object-cover' : 'max-h-64 w-full object-cover'} />}
        <span className="absolute inset-0 grid place-items-center">
          <span className="grid size-12 place-items-center rounded-full bg-black/55 text-white"><Icon name="play" className="size-6" /></span>
        </span>
        {!!file.duration_ms && <span className="absolute bottom-1.5 right-1.5 rounded-full bg-black/60 px-2 py-0.5 text-xs tabular-nums text-white">{clock(file.duration_ms)}</span>}
      </button>
      {open && createPortal(<VideoPlayer file={file} onClose={() => setOpen(false)} />, document.body)}
    </>
  )
}

/** A recording made in a browser does not say how long it is; looking for its end finds out, and the slider works. */
function findLength(video: HTMLVideoElement) {
  if (Number.isFinite(video.duration)) return
  video.addEventListener('durationchange', () => { video.currentTime = 0 }, { once: true })
  video.currentTime = 1e7
}

function VideoPlayer({ file, onClose }: { file: MessageFile; onClose: () => void }) {
  const { t } = useTranslation()
  const { url, failed } = usePictureUrl(`/coach/files/${file.id}/`, 90_000)
  const [broken, setBroken] = useState(false)
  useCloseOnBack(onClose)
  return (
    <div role="dialog" aria-modal="true" aria-label={t('chat.video.title')} className="fixed inset-0 z-[70] flex items-center justify-center bg-black/90 p-3" onClick={onClose}>
      {failed || broken ? <p className="text-white">{t('chat.video.cannotPlay')}</p>
        : !url ? <p className="text-white">{t('common.loading')}</p>
          : <video src={url} controls autoPlay playsInline onLoadedMetadata={(e) => findLength(e.currentTarget)} onError={() => setBroken(true)} onClick={(e) => e.stopPropagation()} className="max-h-full max-w-full rounded-xl" />}
      <button type="button" aria-label={t('common.close')} onClick={onClose}
        className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] grid size-11 place-items-center rounded-full bg-white/15 text-white"><Icon name="close" /></button>
    </div>
  )
}

/** A document: its name and size; a tap saves it (or opens the phone's share menu in the app). */
export function DocumentMessage({ file }: { file: MessageFile }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const open = async () => {
    setBusy(true)
    try {
      const { data } = await api.get<Blob>(`/coach/files/${file.id}/`, { responseType: 'blob', timeout: 90_000 })
      await saveFile(data, file.name, file.name)
    } catch {
      notify('error', t('chat.document.failed'))
    } finally {
      setBusy(false)
    }
  }
  return (
    <button type="button" onClick={() => void open()} disabled={busy} aria-label={t('chat.document.save', { name: file.name })}
      className="flex w-full min-w-0 max-w-64 items-center gap-3 text-left disabled:opacity-60">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand text-[11px] font-bold uppercase text-white">{file.name.split('.').pop()}</span>
      <span className="min-w-0 flex-1">
        <span className="line-clamp-2 break-words text-sm font-semibold">{file.name}</span>
        <span className="block text-xs text-muted">{busy ? t('common.loading') : fileSize(file.size, getFormatLocale())}</span>
      </span>
    </button>
  )
}
