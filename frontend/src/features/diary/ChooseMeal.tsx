import { useTranslation } from 'react-i18next'

import { BottomSheet } from '../../components/BottomSheet'
import { Button, FormError } from '../../components/ui'
import { MacroLine } from '../nutrition/MacroLine'
import type { SavedMeal } from './api'
import { mealTotals } from './weeklyPlan'

/** One's own meals to choose from for a field of the plan, and making a new one on the spot. */
export function ChooseMeal({ title, meals, current, busy = false, error = null, onPick, onNew, onClose }: {
  title: string; meals: SavedMeal[]; current?: string; busy?: boolean; error?: string | null; onPick: (meal: SavedMeal) => void; onNew: () => void; onClose: () => void
}) {
  const { t } = useTranslation()
  return (
    <BottomSheet label={t('nutritionHub.addMeal')} kicker={title} title={t('nutritionHub.addMeal')} onClose={onClose}>
      <div className="mt-3 flex flex-col gap-2 pb-2">
        <FormError message={error} />
        {meals.length === 0 && <p className="text-sm text-muted">{t('nutritionHub.noMealsYet')}</p>}
        {meals.map((meal) => {
          const tot = mealTotals(meal)
          return (
            <button key={meal.id} type="button" disabled={busy} aria-pressed={meal.id === current} onClick={() => onPick(meal)}
              className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-xl bg-card px-3 py-2 text-left active:bg-brand-soft disabled:opacity-50 ${meal.id === current ? 'ring-2 ring-accent' : 'ring-1 ring-line'}`}>
              <span className="min-w-0">
                <span className="block truncate font-semibold">{meal.name}</span>
                <span className="block text-xs text-muted"><MacroLine protein={tot.protein.value} carbs={tot.carbs.value} fat={tot.fat.value} /></span>
              </span>
              <span className="shrink-0 font-semibold tabular-nums">{tot.kcal} {t('nutrition.kcal')}</span>
            </button>
          )
        })}
        <Button className="mt-2" disabled={busy} onClick={onNew}>+ {t('nutritionHub.newMeal')}</Button>
      </div>
    </BottomSheet>
  )
}
