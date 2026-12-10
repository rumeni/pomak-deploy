import { describe, expect, it } from 'vitest'
import { selectedWeeklyItem, templateAttempt, weeklyDraft, weeklyInput, type WeeklyItem } from './weeklyNutrition'
import { planDrafts } from '../diary/mealPlan'
import type { Food } from '../nutrition/api'

describe('weekly nutrition draft', () => {
  it('keeps weekday and quantity, and never mutates the template when tailoring', () => {
    const source: WeeklyItem[] = [{ weekday: 3, meal: 'lunch', food_id: 'food', grams: '150.0',
      food: null, name: '', portion_name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null }]
    const draft = weeklyDraft(source, 'Unavailable')
    expect(draft[0].name).toBe('Unavailable')
    draft[0].grams = '175,5'
    expect(source[0].grams).toBe('150.0')
    expect(weeklyInput(draft)).toEqual([{ weekday: 3, meal: 'lunch', food_id: 'food', grams: '175.5', portion_name: '' }])
  })
})

describe('template creation retry identity', () => {
  it('reuses an ID for identical input and rotates it for changed name or quantity', () => {
    let sequence = 0
    const next = () => String(++sequence)
    const body = { name: 'Week A', items: [{ weekday: 0, meal: 'lunch' as const, food_id: 'food', grams: '100', portion_name: '' }] }
    const original = templateAttempt(null, body, next)
    expect(templateAttempt(original, { ...body, items: body.items.map(x => ({ ...x })) }, next)).toBe(original)
    const renamed = templateAttempt(original, { ...body, name: 'Week B' }, next)
    expect(renamed.id).not.toBe(original.id)
    const resized = templateAttempt(renamed, { ...body, name: 'Week B', items: [{ ...body.items[0], grams: '150' }] }, next)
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
    const drafts = planDrafts([selected], '2026-12-07', 'lunch', new Date('2026-12-07T12:00:00Z'), () => 'entry')
    expect(drafts).toHaveLength(1)
    expect(drafts[0].preview).toMatchObject({ food_id: 'b', grams: '150.0', kcal: '195.0', protein_g: '4.50', portion_name: '' })
    expect(selectedWeeklyItem(item, undefined)?.food_id).toBe('a')
    expect(selectedWeeklyItem(item, 'unknown')).toBeNull()
    expect(selectedWeeklyItem({ ...item, alternatives: [{ food_id: 'b', food: null, grams: '150' }] }, 'b')).toBeNull()
    expect(selectedWeeklyItem({ ...item, food: null }, 'b')?.food_id).toBe('b')
  })

  it('copies template alternatives without mutating source and keeps old empty payloads', () => {
    const draft = weeklyDraft([item], 'Unavailable')
    draft[0].alternatives![0].grams = '160,5'
    expect(item.alternatives![0].grams).toBe('150.0')
    expect(weeklyInput(draft)[0].alternatives).toEqual([{ food_id: 'b', grams: '160.5' }])
    expect(weeklyInput([{ ...draft[0], alternatives: [] }])[0]).not.toHaveProperty('alternatives')
  })
})
