import { useTranslation } from 'react-i18next'
import { useNavigate, useParams } from 'react-router-dom'

import { LoadingScreen, ScreenHeader } from '../../components/ui'
import { useExerciseProgress } from './api'
import { ExerciseProgressView } from './ExerciseProgressView'

/** Napredak u jednoj vežbi: lični rekordi, grafikon po treningu i istorija serija. */
export function ExerciseProgressPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const navigate = useNavigate()
  const { data, isLoading, isError } = useExerciseProgress(id)

  if (isLoading) return <LoadingScreen />
  if (isError || !data) {
    return (
      <>
        <ScreenHeader title={t('progress.title')} onBack={() => navigate(-1)} />
        <p className="p-6 text-center text-danger">{t('progress.loadFailed')}</p>
      </>
    )
  }
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={data.exercise.name} onBack={() => navigate(-1)} />
      <ExerciseProgressView data={data} sessionLink={(session) => `/trening/istorija/${session}`} />
    </div>
  )
}
