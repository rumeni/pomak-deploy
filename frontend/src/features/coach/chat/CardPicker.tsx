import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { BottomSheet } from '../../../components/BottomSheet'
import { Button, FormError } from '../../../components/ui'
import { errorMessage } from '../../../lib/api'
import { useDebounced } from '../../../lib/useDebounced'
import type { ChatTarget } from '../api'
import { MessagePicture } from '../Picture'
import { useCardOptions } from './api'
import { CardView } from './CardView'
import type { ChatSide } from './MessageBubble'
import type { CardOption, CardType } from './model'

/** Kinds with many entries: found by typing. A client's meals and workouts are few and recent. */
const searchable = (type: CardType, isCoach: boolean) => type === 'exercise' || type === 'food' || type === 'workout' || (type === 'meal' && isCoach)

export function SearchField({ value, onChange, label }: { value: string; onChange: (value: string) => void; label: string }) {
  return (
    <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} aria-label={label} enterKeyHint="search"
      autoCapitalize="none" autoCorrect="off" className="app-input min-h-12 w-full rounded-2xl border border-line bg-card px-4 text-base outline-none focus:border-brand" />
  )
}

/** Choosing which exercise, workout, booking... goes into the message. */
export function CardPicker({ type, target, side, onPick, onBack, onClose }: {
  type: CardType
  target: ChatTarget
  side: ChatSide
  onPick: (option: CardOption) => void
  onBack: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const q = useDebounced(query)
  const options = useCardOptions(target, type, q)
  const rows = options.data ?? []
  const title = t(`chat.cards.${type}`)
  const photo = (id: string) => (side.isCoach ? `/coach/clients/${side.clientId}/photos/${id}/image/` : `/progress/photos/${id}/image/`)
  return (
    <BottomSheet label={title} title={title} onClose={onClose}>
      <div className="mt-3 flex min-h-48 flex-col gap-2">
        {searchable(type, side.isCoach) && <SearchField value={query} onChange={setQuery} label={t('chat.attach.search')} />}
        {side.isCoach && type === 'workout' && <p className="text-xs text-muted">{t('chat.attach.workoutCopy')}</p>}
        {options.isLoading && <p className="py-4 text-center text-sm text-muted">{t('common.loading')}</p>}
        <FormError message={options.error ? errorMessage(options.error) : null} />
        {options.data && rows.length === 0 && (
          <div className="py-6 text-center">
            <p className="text-sm text-muted">{t(q.trim() ? 'chat.search.nothing' : side.isCoach && (type === 'measurement' || type === 'photo') ? 'chat.attach.notShared' : 'chat.attach.empty')}</p>
            {side.isCoach && type === 'program' && <Link to="/trener/programi/dodela" className="mt-3 inline-flex min-h-11 items-center text-sm font-semibold underline">{t('chat.attach.assignProgram')}</Link>}
          </div>
        )}
        {type === 'photo' ? (
          <div className="grid grid-cols-3 gap-2">
            {rows.map((option) => (
              <button key={option.id} type="button" onClick={() => onPick(option)} className="rounded-xl text-left active:opacity-80">
                <MessagePicture path={photo(option.id)} still square />
                <span className="mt-1 block truncate text-xs text-muted">{t(`photos.pose_${option.pose}`)}</span>
              </button>
            ))}
          </div>
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map((option) => (
              <li key={option.id}>
                <button type="button" onClick={() => onPick(option)} className="w-full rounded-2xl border border-line bg-card p-3 active:bg-brand-soft"><CardView card={option} compact plain /></button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Button variant="ghost" size="sm" className="mt-3" onClick={onBack}>{t('common.back')}</Button>
    </BottomSheet>
  )
}
