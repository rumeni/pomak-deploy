import type { Weekday } from '../coach/plansApi'
import type { WeeklyItem } from '../coach/weeklyNutrition'
import type { SavedMealItem } from '../diary/model'
import { MEALS, type MealKey } from '../diary/types'
import type { Food, FoodPortion } from '../nutrition/api'
import { nameKey, type Memory } from './memory'
import type { ReadDay, ReadFood } from './parseNutrition'
import { confidence, stem, words, type Catalog, type Confidence } from './words'

/** A written food and what it was recognised as. Counted and weighed ones are asked about apart ("2 jaja", "100 g jaja"). */
export interface FoundFood {
  key: string
  name: string
  /** One of the places it is written in. */
  raw: string
  unit: string
  counted: boolean
  level: Confidence
  best: Food | null
  options: Food[]
  times: number
  free: boolean
}

export const foodKey = (read: ReadFood): string => `${nameKey(read.name)}|${read.grams === null ? `x${read.unit}` : ''}`

export function findFoods(days: ReadDay[], list: Catalog<Food>, byId: Map<string, Food>, memory: Memory): FoundFood[] {
  const found = new Map<string, FoundFood>()
  for (const read of days.flatMap((d) => d.meals.flatMap((m) => m.foods))) {
    const key = foodKey(read)
    const before = found.get(key)
    if (before) { before.times++; continue }
    const known = byId.get(memory.names[nameKey(read.name)] ?? '')
    // Of equally good ones, first a food whose piece has a known weight.
    const weighed = (food: Food) => Number(read.grams === null && gramsOfOne(food, read.unit, memory) !== null)
    const matches = list.find(read.name).sort((a, b) => b.score - a.score || weighed(b.item) - weighed(a.item))
    const level = known || read.free ? 'sure' : confidence(matches)
    found.set(key, {
      key, name: read.name, raw: read.raw, unit: read.unit, counted: read.grams === null, level,
      best: known ?? (read.free || level === 'none' ? null : matches[0].item), options: matches.map((m) => m.item), times: 1, free: read.free && !known,
    })
  }
  return [...found.values()]
}

/** "1 šaka (23 badema)" is one; "3 merice" of 86 g are 28.7 g each. */
const oneOf = (portion: FoodPortion): number => Number(portion.grams) / (Number(/^\d+(?:[.,]\d+)?/.exec(portion.name)?.[0].replace(',', '.')) || 1)

/** A piece of the food itself ("1 jaje", "1 glavica luka"), not a measure of many ("1 šaka (23 badema)"). */
const isPiece = (portion: string, food: Food): boolean => {
  const own = new Set(words(`${food.name} ${food.aliases}`))
  return words(portion.replace(/\([^)]*\)/g, '')).some((w) => own.has(w) || w === stem('komad'))
}

/** Grams of one piece of a food, from what was confirmed before or from the food's portions. null: to be asked. */
export function gramsOfOne(food: Food, unit: string, memory: Memory): number | null {
  const known = memory.grams[`${food.id}|${unit}`]
  if (known) return known
  const named = unit ? food.portions.find((p) => words(p.name).includes(stem(unit))) : food.portions.find((p) => isPiece(p.name, food))
  return named ? Math.round(oneOf(named) * 10) / 10 : null
}

export interface PlannedMeal { weekday: Weekday; meal: MealKey; name: string; items: SavedMealItem[] }

const EMPTY = { portion_name: '', name: '', kcal: null, protein_g: null, carbs_g: null, fat_g: null, fiber_g: null }
/** Kept in the plan by its words, without calories: "Salata po želji". */
export const note = (raw: string): SavedMealItem => ({ ...EMPTY, food: null, grams: null, name: raw.slice(0, 150), kcal: '0.0' })

/** The week as it would be planned. `choose`: the food of a written one and the grams of one piece; null keeps it as a note. */
export function toWeek(days: ReadDay[], choose: (key: string) => { food: Food; each: number | null } | null, mealName: (n: number) => string): PlannedMeal[] {
  const week: ReadDay[] = days.length === 1 && days[0].weekday === null ? Array.from({ length: 7 }, (_, weekday) => ({ ...days[0], weekday })) : days
  return week.flatMap((day) => {
    const places: { name: string; foods: ReadFood[] }[] = []
    // A day in the app has six meals; what is over stays in the last one.
    day.meals.forEach((m) => (places.length < MEALS.length ? places.push({ name: m.name, foods: [...m.foods] }) : places[MEALS.length - 1].foods.push(...m.foods)))
    return places.flatMap(({ name, foods }, i): PlannedMeal[] => {
      const items = foods.map((read): SavedMealItem => {
        const chosen = choose(foodKey(read))
        const grams = chosen && (read.grams ?? (chosen.each === null ? null : chosen.each * (read.count ?? 1)))
        if (!chosen || !grams || grams < 0.1 || grams > 5000) return note(read.raw)
        return { ...EMPTY, food: chosen.food, grams: (Math.round(grams * 10) / 10).toFixed(1) }
      })
      return items.length ? [{ weekday: (day.weekday ?? 0) as Weekday, meal: MEALS[i], name: (name || mealName(i + 1)).slice(0, 100), items: items.slice(0, 30) }] : []
    })
  })
}

/** For a coach: the rows of a client's plan. */
export const toPlanItems = (week: PlannedMeal[]): WeeklyItem[] => week.flatMap(({ weekday, meal, name, items }) =>
  items.map((item) => ({ ...item, weekday, meal, meal_name: name, food_id: item.food?.id ?? null })))

/** For one's own plan: each different meal once, and where it goes. */
export function toOwnPlan(week: PlannedMeal[], newId: () => string, dayName: (weekday: Weekday) => string) {
  const meals = new Map<string, { id: string; name: string; items: Record<string, string | null>[] }>()
  const bodies = week.map((m) => ({ ...m, body: m.items.map((i): Record<string, string | null> => (i.food ? { food_id: i.food.id, grams: i.grams, portion_name: '' } : { name: i.name, kcal: i.kcal })) }))
  const kinds = new Map<string, Set<string>>()
  for (const m of bodies) kinds.set(m.name, (kinds.get(m.name) ?? new Set()).add(JSON.stringify(m.body)))
  const slots = bodies.map((m) => {
    const key = `${m.name}|${JSON.stringify(m.body)}`
    // Another breakfast on another day needs a name of its own.
    if (!meals.has(key)) meals.set(key, { id: newId(), name: kinds.get(m.name)!.size > 1 ? `${m.name.slice(0, 80)} · ${dayName(m.weekday)}` : m.name, items: m.body })
    return { weekday: m.weekday, meal: m.meal, saved_meal_id: meals.get(key)!.id }
  })
  return { meals: [...meals.values()], slots }
}
