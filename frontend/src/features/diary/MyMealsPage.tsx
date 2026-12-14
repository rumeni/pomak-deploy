import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'

import { ActionFeedback } from '../../components/ActionFeedback'
import { Button, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useBackTo } from '../../lib/backNavigation'
import { formatDecimal } from '../../lib/format'
import { useLongPress } from '../../lib/useLongPress'
import { MacroLine } from '../nutrition/MacroLine'
import { MoreButton } from '../training/MoreButton'
import { WorkoutOptions } from '../training/WorkoutOptions'
import { useDeleteSavedMeal, useRestoreSavedMeal, useSavedMeals, type SavedMeal } from './api'
import { mealTotals } from './weeklyPlan'

const HERE = '/ishrana/obroci'

/** Obrok 1, Obrok 2 ... : one's own meals, each opening its foods, and under them adding another. */
export function MyMealsPage() {
  const { t } = useTranslation()
  const back = useBackTo('/ishrana')
  const meals = useSavedMeals()
  const remove = useDeleteSavedMeal()
  const restore = useRestoreSavedMeal()
  const [options, setOptions] = useState<SavedMeal | null>(null)
  const [deleted, setDeleted] = useState<SavedMeal | null>(null)
  const forget = useCallback(() => setDeleted(null), [])
  const empty = meals.data?.length === 0

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('nutritionHub.meals')} onBack={back} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        {meals.isLoading && <p className="py-6 text-center text-muted">{t('common.loading')}</p>}
        {meals.isError && !meals.data && (
          <div className="flex flex-col items-center gap-2 py-4 text-center">
            <p className="text-danger">{t('diary.savedMealsOffline')}</p>
            <Button variant="secondary" size="sm" onClick={() => void meals.refetch()}>{t('common.retry')}</Button>
          </div>
        )}
        {/* The first one waits to be filled in. */}
        {empty && (
          <Link to={`${HERE}/novi`} state={{ from: HERE }} className="app-card flex min-h-16 items-center justify-between !p-4 active:bg-brand-soft">
            <span>
              <span className="block text-lg font-bold tracking-tight">{t('nutritionHub.mealNumber', { number: 1 })}</span>
              <span className="block text-sm text-muted">{t('nutritionHub.emptyMeal')}</span>
            </span>
            <span aria-hidden className="text-muted">›</span>
          </Link>
        )}
        {meals.data?.map((meal) => <MealRow key={meal.id} meal={meal} onHold={() => { remove.reset(); setOptions(meal) }} />)}
        {!!meals.data?.length && (
          <Link to={`${HERE}/novi`} state={{ from: HERE }} className="app-button flex min-h-12 items-center justify-center bg-brand-soft font-semibold text-brand-dark">+ {t('nutritionHub.addMeal')}</Link>
        )}
      </div>

      {options && (
        <WorkoutOptions
          title={options.name} editTo={`${HERE}/${options.id}`} editLabel={t('nutritionHub.editMeal')} from={HERE} removeLabel={t('nutritionHub.deleteMeal')}
          busy={remove.isPending} error={remove.isError ? errorMessage(remove.error) : null} onClose={() => setOptions(null)}
          onRemove={() => remove.mutate(options.id, { onSuccess: () => { restore.reset(); setDeleted(options); setOptions(null) } })}
        />
      )}
      {deleted && (
        <ActionFeedback
          floating kind={restore.isError ? 'error' : 'info'} message={restore.isError ? errorMessage(restore.error) : t('nutritionHub.mealDeleted')} detail={deleted.name}
          action={{ label: t('workoutOptions.undo'), disabled: restore.isPending, onClick: () => restore.mutate(deleted.id, { onSuccess: forget }) }}
          onDismiss={forget}
        />
      )}
    </div>
  )
}

function MealRow({ meal, onHold }: { meal: SavedMeal; onHold: () => void }) {
  const { t } = useTranslation()
  const hold = useLongPress(onHold)
  const tot = mealTotals(meal)
  return (
    <article className="app-card flex items-center gap-1 !p-3">
      <Link to={`${HERE}/${meal.id}`} state={{ from: HERE }} draggable={false} {...hold} className="min-w-0 flex-1 rounded-xl p-2 active:bg-brand-soft">
        <h2 className="truncate text-lg font-bold tracking-tight">{meal.name}</h2>
        <p className="text-sm tabular-nums"><span className="font-semibold">{tot.kcal} {t('nutrition.kcal')}</span> <span className="text-muted">· <MacroLine protein={tot.protein.value} carbs={tot.carbs.value} fat={tot.fat.value} /></span></p>
        <p className="mt-1 line-clamp-2 text-sm text-muted">{meal.items.map((i) => `${i.food?.name ?? i.name}${i.grams ? ` ${formatDecimal(Number(i.grams))} g` : ''}`).join(', ')}</p>
      </Link>
      <MoreButton name={meal.name} onClick={onHold} />
    </article>
  )
}
