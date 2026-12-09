import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button } from '../../components/ui'
import { canShareNatively, copyText, shareNatively, webOrigin } from '../../lib/share'
import { publicProfileUrl, shareLink, type ShareChannel } from './publicProfile'

const CHANNELS: { id: ShareChannel; label: string }[] = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'viber', label: 'Viber' },
  { id: 'sms', label: 'SMS' },
]

/** The share icon: opens the ways to send a coach's public profile. */
export function ShareProfileButton({ coachId, name, own = false, className = '' }: { coachId: string; name: string; own?: boolean; className?: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" aria-label={t('coachSpace.share.open', { name })} onClick={() => setOpen(true)}
        className={`grid size-11 shrink-0 place-items-center rounded-full text-ink active:scale-95 ${className}`}>
        <ShareIcon className="size-6" />
      </button>
      {open && <ShareProfileSheet coachId={coachId} name={name} own={own} onClose={() => setOpen(false)} />}
    </>
  )
}

export function ShareProfileSheet({ coachId, name, own, onClose }: { coachId: string; name: string; own: boolean; onClose: () => void }) {
  const { t } = useTranslation()
  const url = publicProfileUrl(webOrigin(), coachId)
  const text = own ? t('coachSpace.share.ownText') : t('coachSpace.share.text', { name })
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  const copy = async (message: string) => setNotice(await copyText(url) ? { ok: true, text: message } : { ok: false, text: t('coachSpace.share.copyFailed') })
  const system = async () => {
    if (await shareNatively({ title: 'POMAK', text, url, dialogTitle: t('coachSpace.share.title') }) === 'unsupported') {
      await copy(t('coachSpace.share.copied'))
    }
  }

  return (
    <BottomSheet label={t('coachSpace.share.title')} title={t('coachSpace.share.title')} onClose={onClose}>
      <p className="mt-1 text-sm text-muted">{own ? t('coachSpace.share.ownHint') : t('coachSpace.share.hint')}</p>
      <p className="mt-3 truncate rounded-xl bg-card px-3 py-2.5 font-mono text-sm" title={url}>{url}</p>
      {canShareNatively() && (
        <Button className="mt-3 w-full" onClick={() => void system()}>
          <span className="inline-flex items-center gap-2"><ShareIcon className="size-5" />{t('coachSpace.share.system')}</span>
        </Button>
      )}
      <ul className="mt-3 grid grid-cols-2 gap-2">
        {CHANNELS.map((channel) => (
          <li key={channel.id}>
            <a href={shareLink(channel.id, text, url)} target={channel.id === 'whatsapp' ? '_blank' : undefined} rel="noreferrer noopener"
              className="app-button flex min-h-12 items-center justify-center rounded-2xl border border-line bg-card px-3 text-sm font-semibold text-ink">
              {channel.label}
            </a>
          </li>
        ))}
        <li>
          <button type="button" onClick={() => void copy(t('coachSpace.share.instagramHint'))}
            className="app-button flex min-h-12 w-full items-center justify-center rounded-2xl border border-line bg-card px-3 text-sm font-semibold text-ink">
            Instagram
          </button>
        </li>
        <li className="col-span-2">
          <button type="button" onClick={() => void copy(t('coachSpace.share.copied'))}
            className="app-button flex min-h-12 w-full items-center justify-center gap-2 rounded-2xl border border-line bg-card px-3 text-sm font-semibold text-ink">
            <svg aria-hidden className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>
            {t('coachSpace.share.copy')}
          </button>
        </li>
      </ul>
      <p aria-live="polite" className={`mt-3 min-h-5 text-center text-sm font-semibold ${notice?.ok === false ? 'text-danger' : 'text-brand-dark'}`}>
        {notice ? `${notice.ok ? '✓ ' : ''}${notice.text}` : ''}
      </p>
    </BottomSheet>
  )
}

function ShareIcon({ className }: { className: string }) {
  return (
    <svg aria-hidden className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 3v12M7.5 7.5 12 3l4.5 4.5"/><path d="M5 12v6.5A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V12"/>
    </svg>
  )
}
