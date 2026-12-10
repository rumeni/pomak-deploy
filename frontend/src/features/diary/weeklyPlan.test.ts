import { describe, expect, it } from 'vitest'
import { mondayOf, plannedMealFor, weekDates } from './weeklyPlan'

describe('personal weekly meal plan', () => {
  it('uses local calendar Monday through Sunday, including the year boundary', () => {
    expect(mondayOf('2027-01-03')).toBe('2026-12-28')
    expect(weekDates(mondayOf('2027-01-03'))).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31',
      '2027-01-01', '2027-01-02', '2027-01-03',
    ])
    expect(mondayOf('2026-12-07')).toBe('2026-12-07')
  })
  it('selects the exact day and meal, not the previous day or another meal', () => {
    const slots = [
      { date: '2026-12-07', meal: 'breakfast' as const, saved_meal_id: 'a' },
      { date: '2026-12-08', meal: 'breakfast' as const, saved_meal_id: 'b' },
    ]
    expect(plannedMealFor(slots, '2026-12-08', 'breakfast')?.saved_meal_id).toBe('b')
    expect(plannedMealFor(slots, '2026-12-08', 'dinner')).toBeUndefined()
  })
})
