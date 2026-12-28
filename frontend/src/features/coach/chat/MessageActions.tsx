import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../../components/BottomSheet'
import { Button } from '../../../components/ui'
import { copyText } from '../../../lib/share'
import { notify } from '../../../lib/toast'
import type { CoachMessage } from '../api'
import { Icon, type IconName } from './icons'
import { messageBody, messageKind, REACTIONS } from './model'

const EDIT_MS = 24 * 60 * 60 * 1000

/** One row of a menu: an icon and what it does, tall enough for a thumb. */
export function MenuRow({ icon, danger = false, children, ...props }: { icon: IconName; danger?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className={`flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left font-medium active:bg-line hover:bg-line/60 disabled:opacity-50 ${danger ? 'text-danger' : ''}`} {...props}>
      <Icon name={icon} />{children}
    </button>
  )
}

/** What can be done with a message: react, answer, copy, pin, and with one's own edit and delete. */
export function MessageActions({ message, selfId, busy, onReact, onReply, onPin, onEdit, onDelete, onClose }: {
  message: CoachMessage
  selfId: string
  busy: boolean
  onReact: (emoji: string | null) => void
  onReply: () => void
  onPin: (pinned: boolean) => void
  onEdit: () => void
  onDelete: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [deleting, setDeleting] = useState(false)
  const [openedAt] = useState(() => Date.now())
  const own = message.sender_id === selfId
  const body = messageBody(message)
  const mine = message.reactions?.find((r) => r.user_id === selfId)?.emoji
  const copy = async () => {
    onClose()
    notify(await copyText(body) ? 'success' : 'error', t('chat.copied'))
  }
  if (deleting) {
    return (
      <BottomSheet label={t('chat.deleteTitle')} title={t('chat.deleteTitle')} onClose={onClose}>
        <p className="mt-1 text-sm text-muted">{t('chat.deleteText')}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="danger" className="flex-1" disabled={busy} onClick={onDelete}>{t('chat.deleteForBoth')}</Button>
          <Button variant="secondary" className="flex-1" onClick={onClose}>{t('chat.cancel')}</Button>
        </div>
      </BottomSheet>
    )
  }
  return (
    <BottomSheet label={t('chat.messageOptions')} title={t('chat.messageOptions')} onClose={onClose}>
      <div role="group" aria-label={t('chat.react')} className="mt-3 flex justify-between gap-1 rounded-full bg-card p-1 ring-1 ring-line">
        {REACTIONS.map((emoji) => (
          <button key={emoji} type="button" aria-pressed={mine === emoji} disabled={busy} onClick={() => onReact(mine === emoji ? null : emoji)}
            className={`grid h-12 min-w-11 flex-1 place-items-center rounded-full ${mine === emoji ? 'bg-brand-soft ring-2 ring-brand' : 'active:bg-line'}`}><span className="text-2xl leading-none">{emoji}</span></button>
        ))}
      </div>
      <div className="mt-2 flex flex-col">
        <MenuRow icon="reply" onClick={onReply}>{t('chat.reply')}</MenuRow>
        {body && <MenuRow icon="copy" onClick={() => void copy()}>{t('chat.copy')}</MenuRow>}
        <MenuRow icon="pin" disabled={busy} onClick={() => onPin(!message.pinned_at)}>{t(message.pinned_at ? 'chat.unpin' : 'chat.pin')}</MenuRow>
        {own && messageKind(message) !== 'deleted' && body && openedAt - Date.parse(message.created_at) < EDIT_MS && (
          <MenuRow icon="edit" onClick={onEdit}>{t('chat.edit')}</MenuRow>
        )}
        {own && <MenuRow icon="trash" danger onClick={() => setDeleting(true)}>{t('chat.delete')}</MenuRow>}
      </div>
    </BottomSheet>
  )
}
