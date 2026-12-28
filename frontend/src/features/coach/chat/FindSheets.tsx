import { useInfiniteQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../../components/BottomSheet'
import { Button, ChipTabs, FormError } from '../../../components/ui'
import { errorMessage } from '../../../lib/api'
import { getFormatLocale } from '../../../lib/format'
import { useDebounced } from '../../../lib/useDebounced'
import { chatKey, type ChatTarget, type CoachMessage } from '../api'
import { MessagePicture } from '../Picture'
import { loadShared, useMessageSearch, usePinned, type SharedKind } from './api'
import { SearchField } from './CardPicker'
import { DocumentMessage, VideoMessage } from './FileMessage'
import { messageKind } from './model'
import { usePreview } from './words'

const dateOf = (iso: string) => new Date(iso).toLocaleDateString(getFormatLocale(), { day: 'numeric', month: 'short', year: 'numeric' })

interface SheetProps {
  target: ChatTarget
  selfId: string
  peerName: string
  /** Show the message in the conversation. */
  onOpen: (id: string) => void
  onClose: () => void
}

function MessageRow({ message, selfId, peerName, onOpen }: { message: CoachMessage } & Pick<SheetProps, 'selfId' | 'peerName' | 'onOpen'>) {
  const { t } = useTranslation()
  const preview = usePreview()
  return (
    <button type="button" onClick={() => onOpen(message.id)} className="w-full rounded-2xl border border-line bg-card px-3 py-2.5 text-left active:bg-brand-soft">
      <span className="flex items-baseline justify-between gap-2 text-xs">
        <span className="truncate font-bold">{message.sender_id === selfId ? t('chat.you') : peerName}</span>
        <span className="shrink-0 text-muted">{dateOf(message.created_at)}</span>
      </span>
      <span className="line-clamp-3 break-words text-sm">{preview(messageKind(message), message.text)}</span>
    </button>
  )
}

/** Search in one conversation: accents and script (latinica, ćirilica) do not matter. */
export function SearchSheet({ target, selfId, peerName, onOpen, onClose }: SheetProps) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const q = useDebounced(query, 300).trim()
  const found = useMessageSearch(target, q)
  const rows = q.length > 1 ? found.data : undefined
  return (
    <BottomSheet label={t('chat.search.title')} title={t('chat.search.title')} onClose={onClose} initialFocus={(root) => root.querySelector('input')}>
      <div className="mt-3 flex min-h-56 flex-col gap-2">
        <SearchField value={query} onChange={setQuery} label={t('chat.search.placeholder')} />
        <div aria-live="polite" className="flex flex-col gap-2">
          {q.length > 1 && found.isLoading && <p className="py-4 text-center text-sm text-muted">{t('common.loading')}</p>}
          <FormError message={found.error ? errorMessage(found.error) : null} />
          {rows?.length === 0 && <p className="py-6 text-center text-sm text-muted">{t('chat.search.nothing')}</p>}
          {rows?.map((m) => <MessageRow key={m.id} message={m} selfId={selfId} peerName={peerName} onOpen={onOpen} />)}
        </div>
      </div>
    </BottomSheet>
  )
}

export function PinnedSheet({ target, selfId, peerName, onOpen, onClose }: SheetProps) {
  const { t } = useTranslation()
  const pinned = usePinned(target, true)
  return (
    <BottomSheet label={t('chat.pinned')} title={t('chat.pinned')} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-2">
        {pinned.isLoading && <p className="py-4 text-center text-sm text-muted">{t('common.loading')}</p>}
        <FormError message={pinned.error ? errorMessage(pinned.error) : null} />
        {pinned.data?.length === 0 && <p className="py-6 text-center text-sm text-muted">{t('chat.nothingPinned')}</p>}
        {pinned.data?.map((m) => <MessageRow key={m.id} message={m} selfId={selfId} peerName={peerName} onOpen={onOpen} />)}
      </div>
    </BottomSheet>
  )
}

/** All pictures, videos and documents of the conversation. */
export function SharedSheet({ target, onClose }: { target: ChatTarget; onClose: () => void }) {
  const { t } = useTranslation()
  const [kind, setKind] = useState<SharedKind>('images')
  const shared = useInfiniteQuery({
    queryKey: ['coach-shared', chatKey(target), kind],
    queryFn: ({ pageParam }) => loadShared(target, kind, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => (page.more ? page.results.at(-1)?.id : undefined),
    staleTime: 0,
  })
  const items = shared.data?.pages.flatMap((page) => page.results) ?? []
  return (
    <BottomSheet label={t('chat.shared.title')} title={t('chat.shared.title')} onClose={onClose}>
      <ChipTabs className="mt-3" label={t('chat.shared.title')} value={kind} onChange={setKind}
        items={(['images', 'videos', 'documents'] as const).map((value) => ({ value, label: t(`chat.shared.${value}`) }))} />
      <div className="mt-3 min-h-40">
        {shared.isLoading && <p className="py-4 text-center text-sm text-muted">{t('common.loading')}</p>}
        <FormError message={shared.error ? errorMessage(shared.error) : null} />
        {shared.data && items.length === 0 && <p className="py-8 text-center text-sm text-muted">{t(`chat.shared.${kind}Empty`)}</p>}
        {kind === 'documents' ? (
          <ul className="flex flex-col gap-2">
            {items.map((m) => m.file && <li key={m.id} className="rounded-2xl border border-line bg-card p-3"><DocumentMessage file={m.file} /></li>)}
          </ul>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            {items.map((m) => (
              <div key={m.id} className="min-w-0">
                {m.file ? <VideoMessage file={m.file} square /> : m.image ? <MessagePicture imageId={m.image.id} square /> : <MessagePicture path={`/coach/messages/${m.id}/photo/`} square />}
              </div>
            ))}
          </div>
        )}
        {shared.hasNextPage && <Button variant="secondary" size="sm" className="mt-3 w-full" disabled={shared.isFetchingNextPage} onClick={() => void shared.fetchNextPage()}>{t('chat.shared.more')}</Button>}
      </div>
    </BottomSheet>
  )
}
