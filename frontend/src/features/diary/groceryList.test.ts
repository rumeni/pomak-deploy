import { describe, expect, it } from 'vitest'
import type { Food } from '../nutrition/api'
import type { WeeklyItem } from '../coach/weeklyNutrition'
import type { SavedMealItem } from './model'
import { coachGroceries, groceryCheckKey, groceryChoiceScope, groceryReady, personalGroceries } from './groceryList'

const raw: Food = { id: 'raw', name: 'Rice', aliases: '', source: 'usda', source_ref: '', state: 'raw',
  kcal: '360', protein_g: null, carbs_g: null, fat_g: null, fiber_g: null, portions: [], is_custom: false }
const cooked: Food = { ...raw, id: 'cooked', state: 'cooked' }
const recipe: Food = { ...raw, id: 'recipe', source: 'recipe', state: 'prepared', name: 'Rice bowl' }
const item = (food: Food | null, grams: string | null): SavedMealItem => ({
  food, grams, name: '', portion_name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null,
})
const weekly: WeeklyItem = { ...item(raw, '100'), weekday: 0, meal: 'lunch', food_id: raw.id,
  alternatives: [{ food: cooked, food_id: cooked.id, grams: '250' }] }

describe('weekly grocery list', () => {
  it('counts every occurrence of a saved meal, merges only matching IDs, keeps precise grams', () => {
    const meals = [{ id: 'm', name: 'Lunch', items: [item(raw, '100.1'), item(cooked, '200'), item(recipe, '30')] }]
    const result = personalGroceries([
      { date: '2026-12-07', meal: 'lunch', saved_meal_id: 'm' },
      { date: '2026-12-08', meal: 'lunch', saved_meal_id: 'm' },
    ], meals)
    expect(result.omitted).toBe(0)
    expect(result.rows).toMatchObject([{ id: 'raw', grams: 200.2 }, { id: 'cooked', grams: 400 }, { id: 'recipe', grams: 60, recipe: true }])
  })

  it('warns about unavailable, unmeasurable and missing items without inventing weights', () => {
    const list = personalGroceries([
      { date: '2026-12-07', meal: 'lunch', saved_meal_id: 'm' },
      { date: '2026-12-08', meal: 'lunch', saved_meal_id: 'missing' },
    ], [{ id: 'm', name: 'Lunch', items: [item(raw, null), item(null, '50'), item(raw, '5001'), item(raw, '20')] }])
    expect(list.omitted).toBe(4)
    expect(list.rows).toMatchObject([{ id: 'raw', grams: 20 }])
  })

  it('uses just one option per row and refuses an unavailable or unknown explicit choice', () => {
    expect(coachGroceries([weekly, weekly], { '1': cooked.id }).rows).toMatchObject([{ id: 'raw', grams: 100 }, { id: 'cooked', grams: 250 }])
    expect(coachGroceries([weekly], { '0': 'unknown' })).toEqual({ rows: [], omitted: 1 })
    const unavailable = { ...weekly, alternatives: [{ food: null, food_id: cooked.id, grams: '250' }] }
    expect(coachGroceries([unavailable], { '0': cooked.id })).toEqual({ rows: [], omitted: 1 })
    expect(coachGroceries([{ ...weekly, food: null }], { '0': cooked.id }).rows[0].grams).toBe(250)
  })

  it('separates assignment revisions and invalidates checks when the amount changes', () => {
    const week = { coach_name: 'Coach', connection_id: 'a', updated_at: '1', items: [weekly] }
    expect(groceryChoiceScope(week)).not.toBe(groceryChoiceScope({ ...week, updated_at: '2' }))
    expect(groceryChoiceScope(week)).not.toBe(groceryChoiceScope({ ...week, connection_id: 'b' }))
    const row = coachGroceries([weekly], {}).rows[0]
    expect(groceryCheckKey(row)).not.toBe(groceryCheckKey({ ...row, grams: 101 }))
  })
})

describe('shopping list refresh', () => {
  it('keeps successful results during polling and hides failed or uninitialized queries', () => {
    const refreshing = { isSuccess: true, isError: false, isFetching: true }
    const loaded = { isSuccess: true, isError: false, isFetching: false }
    expect(groceryReady(refreshing)).toBe(true)
    expect(groceryReady(loaded, refreshing)).toBe(true)
    expect(groceryReady(loaded, { isSuccess: false, isError: false })).toBe(false)
    expect(groceryReady({ isSuccess: false, isError: true })).toBe(false)
  })
})
