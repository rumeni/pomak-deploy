import { useTranslation } from 'react-i18next'

import { useToggleFavorite } from './favoritesApi'

/** The heart: saves the coach to the athlete's favorites, or removes him. Private to the athlete. */
export function FavoriteButton({ coachId, name, favorite, className = '' }: { coachId: string; name: string; favorite: boolean; className?: string }) {
  const { t } = useTranslation()
  const toggle = useToggleFavorite()
  return (
    <button
      type="button"
      aria-pressed={favorite}
      aria-label={t(favorite ? 'coachSpace.favorites.remove' : 'coachSpace.favorites.add', { name })}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); toggle.mutate({ coachId, favorite: !favorite }) }}
      className={`grid size-11 shrink-0 place-items-center rounded-full active:scale-95 ${favorite ? 'text-rose-500' : 'text-muted'} ${className}`}
    >
      <svg aria-hidden viewBox="0 0 24 24" className="size-6" fill={favorite ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
        <path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2Z" />
      </svg>
    </button>
  )
}
