import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

import { FormError, ScreenHeader } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { api, errorMessage } from '../../lib/api'
import { formatDecimal, toISODate } from '../../lib/format'
import { uuid } from '../../lib/uuid'
import { useDebounced } from '../../lib/useDebounced'
import { useFoods, type Food } from '../nutrition/api'
import { FoodCategories } from '../nutrition/FoodCategories'
import { MacroLine } from '../nutrition/MacroLine'
import { useDeleteSavedMeal, useSavedMeals, type SavedMeal } from './api'
import { mealLabel, mealSettings } from './meals'
import { entryFromFood, entryFromSavedItem, recentGrams, sameRecentPortion } from './model'
import { mealUrl } from './mealUrl'
import { rememberFood, saveDrafts, saveEntry, useRecentFoods } from './store'
import { MEALS, type MealKey } from './types'

/** Izbor namirnice za obrok: nedavne (rade i bez interneta), pretraga baze ili ručni unos. */
export function AddEntryPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { me } = useAuth()
  const [params] = useSearchParams()
  const date = params.get('datum') ?? toISODate(new Date())
  const meal = (MEALS.includes(params.get('obrok') as MealKey) ? params.get('obrok') : 'snack') as MealKey
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const search = useDebounced(q)
  const browsing = Boolean(search || category)
  const results = useFoods(search, category)
  const recent = useRecentFoods(me?.id)
  const savedMeals = useSavedMeals()
  const deleteSaved = useDeleteSavedMeal()
  const addingMealRef = useRef(false)
  const [addingMeal, setAddingMeal] = useState(false)
  const [addMealError, setAddMealError] = useState<string | null>(null)
  const scopeRef = useRef<object | null>(null)
  useLayoutEffect(() => {
    const scope = {}
    scopeRef.current = scope
    return () => { scopeRef.current = null }
  }, [me?.id, date, meal])
  const label = mealLabel(meal, mealSettings(me?.profile.meals), t)
  // A food added from here goes straight into this meal afterwards.
  const newFoodLink = (name: string) =>
    `/ishrana/namirnice/nova?${new URLSearchParams({ ...(name.trim() ? { naziv: name.trim() } : {}), datum: date, obrok: meal })}`

  const choose = async (food: Food) => {
    if (addingMealRef.current) return
    if (me) await rememberFood(me.id, food)
    navigate(`/ishrana/stavka?namirnica=${food.id}&datum=${date}&obrok=${meal}`, { replace: true })
  }

  // Ceo sačuvani obrok odjednom; namirnice daju svoje današnje vrednosti.
  const addSavedMeal = async (saved: SavedMeal) => {
    // A rapid second tap must not generate a second set of entry UUIDs.
    if (!me || addingMealRef.current) return
    addingMealRef.current = true
    setAddingMeal(true)
    setAddMealError(null)
    try {
      const now = new Date()
      const drafts = saved.items.flatMap((item) => entryFromSavedItem(item, uuid(), date, meal, now) ?? [])
      if (!drafts.length) { setAddMealError(t('feedback.emptySavedMeal')); return }
      await saveDrafts(me.id, drafts)
      // The diary is already durable; a failed recent-food cache must not invite a second import.
      await Promise.allSettled(saved.items.filter((item) => item.food).map((item) => rememberFood(me.id, item.food!)))
      navigate(mealUrl(date, meal), { replace: true, state: { diaryFeedback: { ownerId: me.id, date, message: t('feedback.mealAdded'), kind: 'queued' } } })
    } catch (error) {
      setAddMealError(errorMessage(error))
    } finally {
      addingMealRef.current = false
      setAddingMeal(false)
    }
  }

  // Never commit a one-tap repeat from an unverified offline or stale row.
  // The ordinary food editor remains available for offline/manual entry.
  const repeatPortion = async (food: Food) => {
    const grams = recentGrams(food)
    const scope = scopeRef.current
    if (!me || grams === null || !scope || addingMealRef.current) return
    addingMealRef.current = true
    setAddingMeal(true)
    setAddMealError(null)
    try {
      const fresh = (await api.get<Food[]>('/nutrition/recent-foods/', { timeout: 5000 })).data
        .find((item) => item.id === food.id)
      if (scopeRef.current !== scope) return
      if (!sameRecentPortion(food, fresh)) {
        setAddMealError(t('diary.repeatChanged'))
        return
      }
      const id = uuid()
      const draft = entryFromFood(id, date, meal, fresh, grams, '', new Date())
      await saveEntry(me.id, id, draft)
      if (scopeRef.current !== scope) return
      // The diary write is durable. A cache failure must not offer a duplicate retry.
      await Promise.allSettled([rememberFood(me.id, fresh)])
      if (scopeRef.current !== scope) return
      navigate(mealUrl(date, meal), { replace: true, state: { diaryFeedback: { ownerId: me.id, date, message: t('feedback.entryAdded'), kind: 'queued' } } })
    } catch {
      if (scopeRef.current === scope) setAddMealError(t('diary.repeatUnavailable'))
    } finally {
      addingMealRef.current = false
      setAddingMeal(false)
    }
  }

  const onDeleteSaved = (saved: SavedMeal) => {
    if (window.confirm(t('diary.deleteSavedMealConfirm', { name: saved.name }))) deleteSaved.mutate(saved.id)
  }

  const list = browsing ? results.data : recent
  return (
    <div className="min-h-full pb-10">
      <ScreenHeader title={t('diary.addTitle', { meal: label })} onBack={() => navigate(-1)} />
      <div className="mx-auto flex max-w-xl flex-col gap-3 p-4">
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('nutrition.searchPlaceholder')}
          aria-label={t('nutrition.searchAria')}
          className="min-h-12 w-full rounded-xl border border-line bg-card px-4 text-base outline-none focus:border-brand"
        />
        <FoodCategories value={category} onChange={setCategory} />
        {!browsing && (
          <div className="grid grid-cols-2 gap-2">
            <Link to={`${newFoodLink('')}&skeniraj=1`} className="flex min-h-12 items-center justify-center rounded-xl bg-brand-soft px-2 text-center text-sm font-semibold text-brand-dark">{t('diary.scanPackage')}</Link>
            <Link to={newFoodLink('')} className="flex min-h-12 items-center justify-center rounded-xl bg-card px-2 text-center text-sm font-semibold ring-1 ring-line">{t('diary.newFood')}</Link>
            <Link to={`/ishrana/rucni?datum=${date}&obrok=${meal}`} replace className="col-span-2 flex min-h-11 items-center justify-center rounded-xl bg-card px-2 text-sm font-medium ring-1 ring-line">{t('diary.quickCalories')}</Link>
          </div>
        )}

        {!browsing && !!savedMeals.data?.length && (
          <>
            <h2 className="mt-2 text-lg font-semibold">{t('diary.savedMeals')}</h2>
            <ul className="flex flex-col rounded-2xl bg-card shadow-sm ring-1 ring-line/60">
              {savedMeals.data.map((saved) => (
                <li key={saved.id} className="flex items-center border-b border-line last:border-0">
                  <button type="button" disabled={addingMeal} onClick={() => void addSavedMeal(saved)} className="flex min-h-16 flex-1 flex-col justify-center px-4 py-2 text-left active:bg-brand-soft">
                    <span className="font-medium">{saved.name}</span>
                    <span className="line-clamp-1 text-sm text-muted">
                      {t('diary.items', { count: saved.items.length })} · {saved.items.map((i) => i.food?.name ?? i.name).join(', ')}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={t('diary.deleteSavedMeal')}
                    onClick={() => onDeleteSaved(saved)}
                    className="flex size-12 shrink-0 items-center justify-center text-muted active:bg-line"
                  >
                    ✕
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {!browsing && <FormError message={addMealError ?? (deleteSaved.error ? errorMessage(deleteSaved.error) : null)} />}
        {!browsing && savedMeals.isError && <p className="text-sm text-muted">{t('diary.savedMealsOffline')}</p>}

        {!browsing && <h2 className="mt-2 text-lg font-semibold">{t('diary.recent')}</h2>}
        {!browsing && recent?.length === 0 && <p className="text-muted">{t('diary.noRecent')}</p>}
        {browsing && results.isError && <p className="text-sm text-muted">{t('diary.offlineSearch')}</p>}
        {browsing && results.data?.length === 0 && (
          // Nothing found: offer to add it to the food database, with the typed name.
          <div className="flex flex-col gap-2 rounded-2xl bg-card p-4 shadow-sm ring-1 ring-line/60">
            <p className="font-semibold">{t('diary.notFoundTitle', { q: search })}</p>
            <p className="text-sm text-muted">{t('diary.notFoundText')}</p>
            <Link to={`${newFoodLink(search)}&skeniraj=1`} className="flex min-h-12 items-center justify-center rounded-xl bg-brand px-4 font-semibold text-white">
              {t('diary.scanPackage')}
            </Link>
            <Link to={newFoodLink(search)} className="flex min-h-12 items-center justify-center rounded-xl bg-brand-soft px-4 font-semibold text-brand-dark">
              {t('diary.addFoodNamed', { name: search })}
            </Link>
          </div>
        )}

        {!!list?.length && (
          <ul className="flex flex-col rounded-2xl bg-card shadow-sm ring-1 ring-line/60">
            {list.map((food) => (
              <li key={food.id} className="flex items-center border-b border-line last:border-0">
                <button type="button" disabled={addingMeal} onClick={() => void choose(food)} className="flex min-h-16 min-w-0 flex-1 flex-col justify-center px-4 py-2 text-left active:bg-brand-soft">
                  <span className="font-medium">
                    {food.name}
                    {food.source === 'community' && !food.verified && (
                      <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-ink">{t('nutrition.unverified')}</span>
                    )}
                  </span>
                  <span className="text-sm text-muted">
                    {Math.round(Number(food.kcal))} {t('nutrition.kcal')} · <MacroLine protein={food.protein_g} carbs={food.carbs_g} fat={food.fat_g} /> ·{' '}
                    {t('nutrition.per100')}
                  </span>
                </button>
                {!browsing && recentGrams(food) !== null && (
                  <button type="button" disabled={addingMeal} onClick={() => void repeatPortion(food)}
                    aria-label={t('diary.repeatPortionAria', { name: food.name, grams: formatDecimal(recentGrams(food)!) })}
                    className="mr-2 min-h-11 shrink-0 rounded-xl bg-brand-soft px-3 py-2 text-sm font-semibold text-brand-dark disabled:opacity-50">
                    + {formatDecimal(recentGrams(food)!)} g
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {browsing && !!results.data?.length && (
          <Link to={newFoodLink(search)} className="flex min-h-12 items-center justify-center rounded-xl text-sm font-semibold text-brand-dark active:bg-brand-soft">
            {t('diary.notInList', { name: search })}
          </Link>
        )}

        {!browsing && <Link to="/ishrana/namirnice" className="flex min-h-11 items-center justify-center text-sm font-semibold text-brand-dark">{t('nutritionHub.foodsAndRecipes')}</Link>}
        {/* Keep manual entry reachable when searching, too. */}
        {browsing && <Link
          to={`/ishrana/rucni?datum=${date}&obrok=${meal}`}
          replace
          className="mt-2 flex min-h-11 flex-col items-center justify-center rounded-xl px-4 py-2 text-center text-sm text-muted ring-1 ring-line active:bg-line"
        >
          <span className="font-semibold text-ink">{t('diary.quickCalories')}</span>
          <span>{t('diary.quickCaloriesHint')}</span>
        </Link>}
      </div>
    </div>
  )
}
