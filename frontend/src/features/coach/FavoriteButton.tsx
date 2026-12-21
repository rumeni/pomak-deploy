import { useIsMutating } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { FAVORITE_MUTATION, useToggleFavorite } from './favoritesApi'

const HEART = 'M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z'

/**
 * Saves the coach to the athlete's saved coaches, or removes him. Private to the athlete.
 * The heart alone did not say what it does, so it carries a word: Sačuvaj / Sačuvano.
 */
export function FavoriteButton({ coachId, name, favorite, className = '' }: { coachId: string; name: string; favorite: boolean; className?: string }) {
  const { t } = useTranslation()
  const toggle = useToggleFavorite()
  const pending = useIsMutating({ mutationKey: FAVORITE_MUTATION, predicate: (mutation) => (mutation.state.variables as { coachId?: string } | undefined)?.coachId === coachId }) > 0
  return (
    <button
      type="button"
      aria-pressed={favorite}
      disabled={pending}
      aria-busy={pending}
      // The name read out starts with the word on the button (Sačuvaj / Sačuvano), so voice control
      // finds it by what it shows; aria-pressed still tells the state.
      aria-label={t(favorite ? 'coachSpace.favorites.savedAria' : 'coachSpace.favorites.saveAria', { name })}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle.mutate({ coachId, favorite: !favorite }) }}
      className={`inline-flex min-h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-sm font-semibold ring-1 active:scale-95 ${
        favorite ? 'bg-surface text-ink ring-line' : 'bg-card text-ink ring-line'} ${className}`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className={`size-5 ${favorite ? 'text-rose-500' : 'text-muted'}`} fill={favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
        <path d={HEART} />
      </svg>
      {t(favorite ? 'coachSpace.favorites.saved' : 'coachSpace.favorites.saveShort')}
    </button>
  )
}

/** The way to the saved coaches from the coach list: the heart with its name. */
export function SavedCoachesLink({ to }: { to: string }) {
  const { t } = useTranslation()
  return (
    <Link to={to} className="inline-flex min-h-10 items-center gap-1.5 whitespace-nowrap rounded-full bg-card px-3 text-sm font-semibold text-ink ring-1 ring-line active:bg-brand-soft">
      <svg aria-hidden viewBox="0 0 24 24" className="size-5 text-rose-500" fill="currentColor"><path d={HEART} /></svg>
      {t('coachSpace.favorites.short')}
    </Link>
  )
}
