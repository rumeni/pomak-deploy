import { describe, expect, it } from 'vitest'
import { entryFromSavedItem } from '../diary/model'
import { rowItem, rowsOf } from '../diary/mealRows'
import { plannedItems, sameAttempt, selectedWeeklyItem, weeklyInput, type WeeklyItem } from './weeklyNutrition'
import type { Food } from '../nutrition/api'

describe('template creation retry identity', () => {
  it('reuses an ID for identical input and rotates it for changed name or quantity', () => {
    let sequence = 0
    const next = () => String(++sequence)
    const body = { name: 'Week A', items: [{ weekday: 0, meal: 'lunch' as const, food_id: 'food', grams: '100', portion_name: '' }] }
    const original = sameAttempt(null, body, next)
    expect(sameAttempt(original, { ...body, items: body.items.map(x => ({ ...x })) }, next)).toBe(original)
    const renamed = sameAttempt(original, { ...body, name: 'Week B' }, next)
    expect(renamed.id).not.toBe(original.id)
    const resized = sameAttempt(renamed, { ...body, name: 'Week B', items: [{ ...body.items[0], grams: '150' }] }, next)
    expect(resized.id).not.toBe(renamed.id)
    expect(sequence).toBe(3)
  })
})

describe('weekly food alternatives', () => {
  const food: Food = { id: 'a', name: 'Oats', aliases: '', source: 'usda', source_ref: '', state: 'na', kcal: '380.0',
    protein_g: '13.00', carbs_g: '67.00', fat_g: '6.00', fiber_g: null, portions: [], is_custom: false }
  const alternative: Food = { ...food, id: 'b', name: 'Rice', kcal: '130.0', protein_g: '3.00' }
  const item: WeeklyItem = { weekday: 0, meal: 'lunch', food_id: 'a', food, grams: '50.0', portion_name: 'portion',
    name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null,
    alternatives: [{ food_id: 'b', food: alternative, grams: '150.0' }] }

  it('logs only the selected alternative with its own grams and nutrients', () => {
    const selected = selectedWeeklyItem(item, 'b')!
    expect(entryFromSavedItem(selected, 'entry', '2026-12-07', 'lunch', new Date('2026-12-07T12:00:00Z'))!.preview).toMatchObject({ food_id: 'b', grams: '150.0', kcal: '195.0', protein_g: '4.50', portion_name: '' })
    expect(selectedWeeklyItem(item, undefined)?.food_id).toBe('a')
    expect(selectedWeeklyItem(item, 'unknown')).toBeNull()
    expect(selectedWeeklyItem({ ...item, alternatives: [{ food_id: 'b', food: null, grams: '150' }] }, 'b')).toBeNull()
    expect(selectedWeeklyItem({ ...item, food: null }, 'b')?.food_id).toBe('b')
  })

  it('sends shared foods by their ID and what only the coach has with its values', () => {
    const own: Food = { ...food, id: 'mine', name: 'Namaz', is_custom: true }
    const plain = { ...item, alternatives: undefined, portion_name: '' }
    const sent = weeklyInput([...plannedItems({ name: 'Obrok 1', items: [plain, { ...plain, food: own }] }, 2, 'dinner'), item])
    expect(sent[0]).toEqual({ weekday: 2, meal: 'dinner', meal_name: 'Obrok 1', portion_name: '', food_id: 'a', grams: '50' })
    expect(sent[1]).toEqual({ weekday: 2, meal: 'dinner', meal_name: 'Obrok 1', portion_name: '', name: 'Namaz', grams: '50', kcal: '190.0', protein_g: '6.50', carbs_g: '33.50', fat_g: '3.00', fiber_g: null })
    expect(sent[2].alternatives).toEqual([{ food_id: 'b', grams: '150' }])
    // As it comes back it is sent the same way again: nothing has changed.
    const back: WeeklyItem = { ...plain, weekday: 2, meal: 'dinner', meal_name: 'Obrok 1', food: null, food_id: null, name: 'Namaz', grams: '50.0', kcal: '190.0', protein_g: '6.50', carbs_g: '33.50', fat_g: '3.00' }
    expect(weeklyInput([back])).toEqual([sent[1]])
    // With another amount its values follow.
    const [row] = rowsOf([back])
    expect(rowItem({ ...row, grams: '100' })).toMatchObject({ grams: '100', kcal: '380.0', protein_g: '13.00', fiber_g: null })
    expect(rowItem({ ...row, grams: '0' })).toBeNull()
  })
})
