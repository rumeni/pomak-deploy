import i18n from '../../i18n'
import { formatDecimal, getFormatLocale } from '../../lib/format'
import { FOOD_CATEGORIES } from '../nutrition/categories'
import type { StudioCategory, StudioPortion } from './api'

const NUMBERS = new Set(['kcal', 'protein_g', 'carbs_g', 'fat_g', 'fiber_g'])

export function foodCategoryName(key: string): string {
  const row = FOOD_CATEGORIES.find(([id]) => id === key)
  if (!row) return i18n.t('studio.noCategory')
  return i18n.language.startsWith('en') ? row[2] : row[1]
}

export const exerciseCategoryName = (c: StudioCategory): string =>
  [i18n.t(`muscle.${c.muscle}`), i18n.t(`kalExercises.${c.focus}`), i18n.t(`kalExercises.${c.joint}`)].join(' · ')

/** A logged value as the editor sees it in the form: "12,5", "Voće", "šolja 180 g". */
export function changeValue(field: string, value: unknown): string {
  if (value === null || value === undefined) return i18n.t('studio.unknown')
  if (typeof value === 'boolean') return i18n.t(value ? 'studio.yes' : 'studio.no')
  if (field === 'category') return foodCategoryName(String(value))
  if (Array.isArray(value)) {
    if (!value.length) return i18n.t('studio.empty')
    if (field === 'portions') {
      return (value as StudioPortion[]).map((p) => `${[p.name, p.name_en].filter(Boolean).join(' / ')} ${formatDecimal(Number(p.grams))} g`).join(', ')
    }
    return (value as StudioCategory[]).map(exerciseCategoryName).join('; ')
  }
  const text = String(value)
  if (!text) return i18n.t('studio.empty')
  if (NUMBERS.has(field)) return formatDecimal(Number(text))
  if (field === 'state') return i18n.t(`nutrition.state_${text}`)
  if (['muscle', 'equipment', 'measurement'].includes(field)) return i18n.t(`${field}.${text}`)
  if (field === 'load_mode') return i18n.t(text === 'per_side' ? 'newExercise.perSide' : 'newExercise.total')
  return text
}

/** "14. 12. 2026. 13:05" in the phone's time zone. */
export function changeTime(iso: string): string {
  return new Intl.DateTimeFormat(getFormatLocale(), {
    day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
  }).format(new Date(iso))
}
