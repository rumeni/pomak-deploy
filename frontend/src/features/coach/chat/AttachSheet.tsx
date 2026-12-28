import type { ChangeEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../../components/BottomSheet'
import { Icon, type IconName } from './icons'
import { CARD_TYPES, type CardType } from './model'

const DOCUMENTS = '.pdf,.doc,.docx,.xls,.xlsx,application/pdf,application/msword,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const tile = 'flex min-h-[5.25rem] w-full cursor-pointer flex-col items-center justify-start gap-1.5 rounded-2xl px-0.5 py-2 active:bg-line hover:bg-line/60'

function TileFace({ icon, label }: { icon: IconName; label: string }) {
  return (
    <>
      <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-brand-soft text-brand-dark"><Icon name={icon} className="size-6" /></span>
      <span className="w-[calc(100%+0.5rem)] text-center text-xs font-medium leading-tight [overflow-wrap:break-word]">{label}</span>
    </>
  )
}

function FileTile({ icon, label, accept, onFile }: { icon: IconName; label: string; accept: string; onFile: (file: File) => void }) {
  const pick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (file) onFile(file)
  }
  return (
    <label className={`${tile} focus-within:outline-2 focus-within:outline-accent`}>
      <TileFace icon={icon} label={label} />
      <input type="file" accept={accept} className="sr-only" onChange={pick} />
    </label>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-3">
      <h3 className="mb-1 text-xs font-semibold text-muted">{title}</h3>
      <div className="grid grid-cols-3 gap-1 min-[360px]:grid-cols-4">{children}</div>
    </section>
  )
}

/** Everything the + beside a message can send: files, things from the app, and a coach's tools. */
export function AttachSheet({ isCoach, onFile, onCard, onQuickReplies, onSchedule, onClose }: {
  isCoach: boolean
  onFile: (kind: 'image' | 'video' | 'document', file: File) => void
  onCard: (type: CardType) => void
  onQuickReplies: () => void
  onSchedule: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <BottomSheet label={t('chat.attach.title')} title={t('chat.attach.title')} onClose={onClose}>
      <Group title={t('chat.attach.files')}>
        <FileTile icon="image" label={t('chat.kinds.image')} accept="image/*" onFile={(f) => onFile('image', f)} />
        <FileTile icon="video" label={t('chat.kinds.video')} accept="video/*" onFile={(f) => onFile('video', f)} />
        <FileTile icon="document" label={t('chat.kinds.document')} accept={DOCUMENTS} onFile={(f) => onFile('document', f)} />
      </Group>
      <Group title={t('chat.attach.fromApp')}>
        {CARD_TYPES.map((type) => <button key={type} type="button" className={tile} onClick={() => onCard(type)}><TileFace icon={type} label={t(`chat.cards.${type}`)} /></button>)}
      </Group>
      {isCoach && (
        <Group title={t('chat.attach.tools')}>
          <button type="button" className={tile} onClick={onQuickReplies}><TileFace icon="bolt" label={t('chat.quick.title')} /></button>
          <button type="button" className={tile} onClick={onSchedule}><TileFace icon="clock" label={t('chat.schedule.title')} /></button>
        </Group>
      )}
    </BottomSheet>
  )
}
