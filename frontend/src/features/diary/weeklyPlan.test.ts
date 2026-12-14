import { describe, expect, it } from 'vitest'
import type { Food } from '../nutrition/api'
import { roundParts } from './model'
import { dayTotals, mealTotals, mondayOf, plannedMeal, unavailableItems, weekDates, weekdayOfDate } from './weeklyPlan'

describe('personal weekly meal plan', () => {
  it('uses local calendar Monday through Sunday, including the year boundary', () => {
    expect(mondayOf('2027-01-03')).toBe('2026-12-28')
    expect(weekDates(mondayOf('2027-01-03'))).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
      '2027-01-01', '2027-01-02', '2027-01-03',
    ])
    expect(mondayOf('2026-12-07')).toBe('2026-12-07')
  })
  const food = { id: 'f', name: 'Ovas', kcal: '371.3', protein_g: '13.15', carbs_g: '58.7', fat_g: null, fiber_g: null, portions: [] } as unknown as Food
  const item = { food, grams: '65', portion_name: '', name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null }
  const oats = { id: 'a', name: 'Ovsena', items: [item, { ...item, food: null, grams: null, name: 'Kafa', kcal: '4.0' }] }
  const slots = [{ weekday: 0 as const, meal: 'breakfast' as const, saved_meal_id: 'a' }, { weekday: 0 as const, meal: 'dinner' as const, saved_meal_id: 'a' }, { weekday: 1 as const, meal: 'lunch' as const, saved_meal_id: 'gone' }]

  it('goes by weekday, Monday first, and ignores a deleted meal', () => {
    expect(['2026-12-14', '2026-12-20'].map(weekdayOfDate)).toEqual([0, 6])
    expect(plannedMeal(slots, [oats], 0, 'breakfast')?.id).toBe('a')
    expect(plannedMeal(slots, [oats], 0, 'lunch')).toBeUndefined()
    expect(plannedMeal(slots, [oats], 1, 'lunch')).toBeUndefined()
  })
  it('adds up exactly as the diary would after logging it', () => {
    // 371,3 × 0,65 = 241,345 → 241,3 as an entry; + 4 = 245,3; twice = 490,6.
    expect(mealTotals(oats).kcal).toBe(245)
    expect(dayTotals(slots, [oats], 0).kcal).toBe(491)
    expect(dayTotals(slots, [oats], 0).fat).toEqual({ value: 0, unknown: 4 })
    expect(dayTotals(slots, [oats], 1).kcal).toBe(0)
  })
  it('notices an item whose food is gone', () => {
    expect(unavailableItems(oats)).toBe(0)
    expect(unavailableItems({ ...oats, items: [{ ...item, food: null }] })).toBe(1)
  })
  it("a day's meals add up to its total", () => {
    expect(roundParts([100.4, 100.4])).toEqual([101, 100])
    expect(roundParts([0, 0.5, 0.5, 0.5])).toEqual([0, 1, 1, 0])
    expect(roundParts([])).toEqual([])
  })
})
