import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

import { Button, Field, FormError, LoadingScreen, ScreenHeader } from '../../components/ui'
import { errorMessage } from '../../lib/api'
import { useAskBeforeBack, useCloseOnBack, useReturnTo } from '../../lib/backNavigation'
import { useUnsavedWarning } from '../../lib/useUnsavedWarning'
import { uuid } from '../../lib/uuid'
import { useSavedMeals, useSaveMeal, type SavedMeal } from './api'
import { MealItems } from './MealItems'
import { nextMealNumber, rowsOf, savedMealItems, useRowsIssue } from './mealRows'
import { MAX_SAVED_MEAL_NAME_LENGTH } from './savedMealValidation'

/** A new meal of one's own (/ishrana/obroci/novi) or an edit of one, with its calories as it is put together. */
export function SavedMealPage() {
  const { t } = useTranslation()
  const { id } = useParams()
  const navigate = useNavigate()
  const meals = useSavedMeals()
  if (meals.isLoading) return <LoadingScreen />
  if (!id) return <MealForm number={nextMealNumber(meals.data ?? [], (number) => t('nutritionHub.mealNumber', { number }))} />
  const meal = meals.data?.find((m) => m.id === id)
  if (!meal) {
    return (
      <>
        <ScreenHeader title={t('nutritionHub.editMeal')} onBack={() => navigate(-1)} />
        <p className="p-6 text-center text-danger">{t(meals.isError ? 'diary.savedMealsOffline' : 'nutritionHub.mealNotFound')}</p>
      </>
    )
  }
  // Opened once: a refresh in the background must not replace a half-finished edit.
  return <MealForm key={meal.id} meal={meal} />
}

function MealForm({ meal, number = 1 }: { meal?: SavedMeal; number?: number }) {
  const { t } = useTranslation()
  // Saved under its number when no name is given.
  const [defaultName] = useState(() => meal?.name ?? t('nutritionHub.mealNumber', { number }))
  const navigate = useNavigate()
  const goBackTo = useReturnTo()
  const from = (useLocation().state as { from?: string } | null)?.from
  const returnTo = from?.startsWith('/ishrana/') ? from : '/ishrana/obroci'
  const save = useSaveMeal(!meal)
  const [id] = useState(() => meal?.id ?? uuid())
  const [revision] = useState(meal?.updated_at)
  const [name, setName] = useState(meal?.name ?? '')
  const [rows, setRows] = useState(() => rowsOf(meal?.items ?? []))
  const issue = useRowsIssue()
  const [error, setError] = useState<string | null>(null)
  const fingerprint = JSON.stringify([name, rows])
  const [initial] = useState(fingerprint)
  const dirty = fingerprint !== initial
  const confirmLeave = useUnsavedWarning(dirty)
  const allowLeaving = useAskBeforeBack(dirty, t('common.leaveUnsaved'))
  const leave = () => confirmLeave(() => { allowLeaving(); navigate(-1) })
  useCloseOnBack(leave, dirty)

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (save.isPending) return
    const bad = issue(rows)
    setError(bad)
    if (bad) return
    save.mutate({ id, name: name.trim() || defaultName, items: savedMealItems(rows), ...(revision ? { revision } : {}) }, {
      onSuccess: (saved) => { allowLeaving(); goBackTo(returnTo, meal ? null : { createdMealId: saved.id }) },
    })
  }

  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={name.trim() || defaultName} onBack={leave} />
      <form className="mx-auto flex max-w-xl flex-col gap-4 p-4" onSubmit={onSubmit} noValidate>
        <Field label={`${t('nutritionHub.mealName')} (${t('common.optional')})`} name="name" placeholder={defaultName} maxLength={MAX_SAVED_MEAL_NAME_LENGTH} value={name} onChange={(e) => setName(e.target.value)} />
        <MealItems rows={rows} onChange={setRows} startPicking={!meal} />
        <FormError message={error ?? (save.isError ? errorMessage(save.error) : null)} />
        <Button type="submit" disabled={save.isPending}>{t(save.isPending ? 'common.saving' : 'common.save')}</Button>
      </form>
    </div>
  )
}
