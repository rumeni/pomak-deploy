import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'

import { Button, Card, FormError, ScreenHeader } from '../../components/ui'
import { CompareLink } from './ComparePage'
import { errorMessage } from '../../lib/api'
import { useDebounced } from '../../lib/useDebounced'
import { CoachRow } from './FindCoach'
import { useFavorites, type FavoriteSort } from './favoritesApi'

const SORTS: FavoriteSort[] = ['added', 'name', 'rating']

/** The athlete's saved coaches: search, order, and the way back to all coaches. */
export function FavoritesPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<FavoriteSort>('added')
  const search = useDebounced(q, 300)
  const favorites = useFavorites(search.trim(), sort)
  const rows = favorites.data?.coaches ?? []
  const searching = !!search.trim()

  return (
    <div className="flex min-h-full flex-col pb-8">
      <ScreenHeader title={t('coachSpace.favorites.title')} onBack={() => navigate('/treneri')} />
      <div className="mx-auto flex w-full max-w-xl flex-col gap-2 px-3 py-2">
        <label className="flex min-h-11 items-center gap-2 rounded-xl bg-card px-3 ring-1 ring-line">
          <svg aria-hidden className="size-5 shrink-0 text-muted" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg>
          <span className="sr-only">{t('coachSpace.favorites.search')}</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('coachSpace.favorites.search')} className="min-w-0 flex-1 bg-transparent py-2 text-base outline-none" />
        </label>
        <div role="group" aria-label={t('coachSpace.discovery.sortLabel')} className="flex gap-1.5 overflow-x-auto pb-0.5">
          {SORTS.map((s) => (
            <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)}
              className={`min-h-10 shrink-0 rounded-full px-3.5 text-sm font-semibold ring-1 ${sort === s ? 'bg-accent text-black ring-accent' : 'bg-card text-ink ring-line'}`}>
              {t(`coachSpace.favorites.sort_${s}`)}
            </button>
          ))}
          <CompareLink />
        </div>
      </div>
      <div className="mx-auto flex w-full max-w-xl flex-col gap-2 px-3">
        {favorites.isLoading && (
          <ul aria-hidden className="flex flex-col gap-2">
            {[0, 1].map((i) => <li key={i} className="app-card h-32 animate-pulse !p-4 motion-reduce:animate-none" />)}
          </ul>
        )}
        {favorites.isError && !favorites.data && (
          <Card>
            <FormError message={errorMessage(favorites.error)} />
            <Button variant="secondary" className="mt-3" onClick={() => void favorites.refetch()}>{t('common.retry')}</Button>
          </Card>
        )}
        {favorites.data && rows.length === 0 && (
          <Card className="text-center">
            <p className="font-semibold">{searching ? t('coachSpace.favorites.noMatch') : t('coachSpace.favorites.emptyTitle')}</p>
            {!searching && <p className="mt-1 text-sm text-muted">{t('coachSpace.favorites.emptyText')}</p>}
            {!searching && (
              <Link to="/treneri" className="app-button mt-3 inline-flex min-h-11 items-center justify-center rounded-xl bg-accent px-4 text-sm font-bold text-black">
                {t('coachSpace.directory.exploreCoaches')}
              </Link>
            )}
          </Card>
        )}
        <ul className="flex flex-col gap-2">{rows.map((coach) => <CoachRow key={coach.id} coach={coach} source="favorites" />)}</ul>
        {rows.length > 0 && <p className="px-1 text-xs text-muted">{t('coachSpace.favorites.privacy')}</p>}
      </div>
    </div>
  )
}
