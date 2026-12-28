import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { Button, Card, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { formatShortDate, toISODate } from '../../lib/format'
import { ExerciseProgressView } from '../progress/ExerciseProgressView'
import { isMissingResource } from './access'
import { useClientExercise, useClientExercises } from './deskApi'
import { useClientGuard } from './guard'
import { matchesSearch } from './workspace'

const SHOWN = 6

/** The exercises the client has done, the latest first; each opens its records and chart. */
export function ClientExercises({ clientId }: { clientId: string }) {
  const { t } = useTranslation()
  const query = useClientExercises(clientId)
  const guard = useClientGuard(clientId, query)
  const [all, setAll] = useState(false)
  const [search, setSearch] = useState('')
  if (guard.state === 'revoked') return null
  const list = query.data?.exercises ?? []
  const found = list.filter(({ exercise }) => matchesSearch(exercise.name, search))
  return (
    <Card title={t('desk.exercises.title')}>
      {query.isLoading && <p className="text-muted">{t('common.loading')}</p>}
      {query.isError && !query.data && <FormError message={t('errors.loadFailed')} />}
      {query.data && list.length === 0 && <p className="text-muted">{t('desk.exercises.none')}</p>}
      {all && (
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} aria-label={t('desk.exercises.search')} placeholder={t('desk.exercises.search')}
          className="app-input mb-2 min-h-12 w-full rounded-2xl border border-line bg-card px-4 text-base outline-none focus:border-brand" />
      )}
      <ul className="flex flex-col divide-y divide-line">
        {(all ? found : list.slice(0, SHOWN)).map(({ exercise, sessions, last_performed }) => (
          <li key={exercise.id}>
            <Link to={`/trener/klijenti/${clientId}/vezba/${exercise.id}`} className="flex min-h-12 items-center justify-between gap-3 py-2">
              <span className="min-w-0">
                <span className="block truncate font-semibold">{exercise.name}</span>
                <span className="block text-xs text-muted">{t('desk.exercises.sessions', { count: sessions })} · {formatShortDate(toISODate(new Date(last_performed)))}</span>
              </span>
              <span aria-hidden className="text-muted">›</span>
            </Link>
          </li>
        ))}
      </ul>
      {!all && list.length > SHOWN && <Button variant="ghost" size="sm" className="mt-1" onClick={() => setAll(true)}>{t('desk.exercises.all', { count: list.length })}</Button>}
    </Card>
  )
}

/** One exercise of a client, as the client sees it himself; a workout opens its review. */
export function ClientExercisePage() {
  const { t } = useTranslation()
  const { id = '', exerciseId = '' } = useParams()
  const navigate = useNavigate()
  const query = useClientExercise(id, exerciseId)
  const guard = useClientGuard(id, query)
  const back = () => navigate(`/trener/klijenti/${id}?tab=progress`)
  const data = guard.state === 'revoked' ? undefined : query.data
  if (query.isLoading) return <LoadingScreen />
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={data?.exercise.name ?? t('desk.exercises.title')} onBack={back} />
      {data ? <ExerciseProgressView data={data} sessionLink={(session) => `/trener/klijenti/${id}/trening/${session}`} /> : (
        <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
          <FormError message={t(guard.state === 'revoked' ? 'coachSpace.client.noAccess' : isMissingResource(query.error) ? 'desk.exercises.gone' : 'errors.loadFailed')} />
          {guard.state !== 'revoked' && <Button variant="secondary" onClick={() => void query.refetch()}>{t('common.retry')}</Button>}
        </div>
      )}
    </div>
  )
}
