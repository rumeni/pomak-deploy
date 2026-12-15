import { useState } from 'react'
import { useTranslation } from 'react-i18next'

import { useDebounced } from '../../lib/useDebounced'
import { useFoods, type Food } from './api'
import { FoodCategories } from './FoodCategories'
import { MacroLine } from './MacroLine'

/**
 * Finds one food for a recipe or a meal. A recipe cannot contain another recipe; a meal can.
 * `sharedExcept`: only foods that everybody has, without these.
 */
export function FoodSearch({ onPick, onClose, withRecipes = false, sharedExcept }: { onPick: (food: Food) => void; onClose: () => void; withRecipes?: boolean; sharedExcept?: string[] }) {
  const { t } = useTranslation()
  const [q, setQ] = useState('')
  const [category, setCategory] = useState('')
  const search = useDebounced(q)
  const { data, isLoading, isError } = useFoods(search, category)
  const foods = data?.filter((f) => (withRecipes || f.source !== 'recipe') && (!sharedExcept || (!f.is_custom && !sharedExcept.includes(f.id))))

  return (
    <div className="flex flex-col gap-2 rounded-2xl bg-card p-3 shadow-sm ring-1 ring-line/60">
      <div className="flex gap-2">
        <input
          type="search"
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('nutrition.searchPlaceholder')}
          aria-label={t('recipe.searchIngredient')}
          className="min-h-12 min-w-0 flex-1 rounded-xl border border-line bg-surface px-4 text-base outline-none focus:border-brand focus:bg-card"
        />
        <button type="button" onClick={onClose} aria-label={t('recipe.closeSearch')} className="flex size-12 items-center justify-center rounded-xl text-muted active:bg-line">
          ✕
        </button>
      </div>
      <FoodCategories value={category} onChange={setCategory} />
      {isLoading && <p className="py-2 text-center text-sm text-muted">{t('common.loading')}</p>}
      {isError && <p className="py-2 text-center text-sm text-danger">{t('nutrition.loadFailed')}</p>}
      {foods?.length === 0 && <p className="py-2 text-center text-sm text-muted">{t('recipe.noIngredientResults', { q: search })}</p>}
      <ul className="flex flex-col">
        {foods?.map((food) => (
          <li key={food.id} className="border-b border-line last:border-0">
            <button type="button" onClick={() => onPick(food)} className="flex min-h-14 w-full flex-col justify-center px-2 py-1.5 text-left active:bg-brand-soft">
              <span className="font-medium">
                {food.name}
                {food.source === 'community' && !food.verified && (
                  <span className="ml-2 rounded-full bg-accent/15 px-2 py-0.5 text-xs font-semibold text-ink">{t('nutrition.unverified')}</span>
                )}
              </span>
              <span className="text-xs text-muted">
                {Math.round(Number(food.kcal))} {t('nutrition.kcal')} · <MacroLine protein={food.protein_g} carbs={food.carbs_g} fat={food.fat_g} /> · {t('nutrition.per100')}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
