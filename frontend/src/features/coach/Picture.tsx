import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'

import { useCloseOnBack } from '../../lib/backNavigation'
import { usePictureUrl } from './pictures'

/**
 * A picture from a conversation: a thumbnail that opens full screen. `path` is for one that lives
 * elsewhere, `still` for one inside something that is itself a link, `square` for a grid.
 */
export function MessagePicture({ imageId, path, still = false, square = false }: { imageId?: string; path?: string; still?: boolean; square?: boolean }) {
  const { t } = useTranslation()
  const { url, failed } = usePictureUrl(path ?? `/coach/images/${imageId}/`)
  const [open, setOpen] = useState(false)
  useCloseOnBack(() => setOpen(false), open)
  if (failed) return <p className="text-xs text-muted">{t('coach.pictures.unavailable')}</p>
  if (!url) return <span className={`block animate-pulse rounded-lg bg-line ${square ? 'aspect-square w-full' : 'h-40 w-56 max-w-full'}`} aria-label={t('common.loading')} />
  const picture = <img src={url} alt={t('coach.pictures.alt')} className={square ? 'aspect-square w-full rounded-lg object-cover' : 'max-h-64 max-w-full rounded-lg object-contain'} />
  if (still) return picture
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="block w-full" aria-label={t('coach.pictures.open')}>{picture}</button>
      {/* On the page itself, so nothing in the conversation can cover or clip it. */}
      {open && createPortal((
        <div role="dialog" aria-modal="true" aria-label={t('coach.pictures.alt')}
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-4" onClick={() => setOpen(false)}>
          <img src={url} alt={t('coach.pictures.alt')} className="max-h-full max-w-full object-contain" />
          <button type="button" className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] flex size-11 items-center justify-center rounded-full bg-white/15 text-xl text-white"
            aria-label={t('common.close')} onClick={() => setOpen(false)}>✕</button>
        </div>
      ), document.body)}
    </>
  )
}
