// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'

import type { Exercise } from './api'

const exercise = (id: string, muscle: string, name: string) => ({
  id, slug: id, muscle, name, aliases: '', equipment: 'barbell', measurement: 'weight_reps', load_mode: 'total', instructions: '', is_custom: false, kal_categories: [],
})
const library = vi.hoisted(() => ({ rows: [] as Record<string, unknown>[] }))
vi.mock('../../lib/api', () => ({
  api: { get: vi.fn(async (_url: string, { params }: { params: { muscle?: string; q?: string } }) => ({
    data: library.rows.filter((e) => (!params.muscle || e.muscle === params.muscle || (e.kal_categories as { muscle: string }[])?.some(c => c.muscle === params.muscle)) && (!params.q || (e.name as string).includes(params.q))),
  })) },
  errorMessage: () => 'greška',
}))

import i18n from '../../i18n'
import { ExercisePicker } from './ExercisePicker'

let host: HTMLDivElement
let root: Root
const added = vi.fn()
const closed = vi.fn()
const wait = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
const button = (text: string) => [...document.querySelectorAll<HTMLElement>('button')].find((b) => (b.getAttribute('aria-label') ?? b.textContent)?.trim().startsWith(text))
const tap = async (text: string) => {
  const found = button(text)
  if (!found) throw new Error(`no "${text}" in: ${host.textContent}`)
  await act(async () => { found.click() })
  await wait()
}
const choose = async (name: string) => {
  await act(async () => [...host.querySelectorAll('label')].find((l) => l.textContent?.includes(name))!.querySelector('input')!.click())
}
const browserBack = async () => { await act(async () => { window.history.back() }); await wait() }

/** happy-dom has no session history: entries and popstate as in a browser. */
function fakeHistory() {
  const entries: unknown[] = [{ idx: 3 }]
  let at = 0
  const go = (by = 0) => setTimeout(() => {
    at = Math.max(0, at + by)
    window.dispatchEvent(new PopStateEvent('popstate', { state: entries[at] }))
  })
  vi.spyOn(window.history, 'pushState').mockImplementation((state) => { entries.splice(++at, Infinity, state) })
  vi.spyOn(window.history, 'go').mockImplementation(go)
  vi.spyOn(window.history, 'back').mockImplementation(() => { go(-1) })
  return () => at
}

let position: () => number
beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  position = fakeHistory()
  library.rows = [exercise('bench-press', 'chest', 'Potisak'), exercise('barbell-row', 'back', 'Veslanje'), exercise('treadmill', 'cardio', 'Trčanje')]
  added.mockReset()
  closed.mockReset()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root.render(
    <QueryClientProvider client={new QueryClient()}><ExercisePicker onClose={closed} onAdd={added} /></QueryClientProvider>,
  ))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

it('opens on the muscle map, with one search field above it and no list yet', () => {
  expect(host.querySelector('svg.muscle-map-figure')).toBeTruthy()
  expect(host.querySelectorAll('input[type="search"]')).toHaveLength(1)
  expect(host.querySelector('select')).toBeNull()
  expect(host.textContent).not.toContain('Potisak')
})

it('typing a name on the map opens every exercise with that search, and back returns to an empty map', async () => {
  const field = host.querySelector<HTMLInputElement>('input[type="search"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, 'Ves')
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await wait(400)
  expect(host.querySelector('svg.muscle-map-figure')).toBeNull()
  const list = host.querySelector<HTMLInputElement>('input[type="search"]')!
  expect(list.value).toBe('Ves')
  expect(document.activeElement).toBe(list)
  expect(host.textContent).toContain('Sve vežbe')
  expect(host.textContent).toContain('Veslanje')
  expect(host.textContent).not.toContain('Potisak')
  await choose('Veslanje')
  await browserBack()
  expect(host.querySelector('svg.muscle-map-figure')).toBeTruthy()
  expect(host.querySelector<HTMLInputElement>('input[type="search"]')!.value).toBe('')
  await tap('Dodaj')
  expect(added).toHaveBeenCalledWith([expect.objectContaining({ id: 'barbell-row' })])
})

it('back goes one step at a time and keeps the map and the chosen exercises', async () => {
  await tap('Žena')
  await tap('Grudi')
  await tap('Prikaži vežbe')
  await choose('Potisak')
  await browserBack()
  expect(button('Prikaži vežbe')).toBeTruthy()
  await browserBack()
  expect(button('Žena')!.getAttribute('aria-pressed')).toBe('true')
  expect(button('Dodaj (1)')).toBeTruthy()
  expect(closed).not.toHaveBeenCalled()

  await tap('Leđa')
  await tap('Prikaži vežbe')
  await choose('Veslanje')
  await tap('Dodaj (2)')
  expect(added.mock.calls[0][0].map((e: Exercise) => e.id)).toEqual(['bench-press', 'barbell-row'])
  expect(closed).toHaveBeenCalledTimes(1)
  expect(position()).toBe(0) // nothing of the picker is left in the history
})

it('asks before leaving with exercises that were not added', async () => {
  await tap('Kardio') // no place on the body: straight to its exercises
  await choose('Trčanje')
  await browserBack()
  const ask = vi.fn(() => false)
  window.confirm = ask
  await tap('Nazad')
  await browserBack() // the browser's button asks as well, and comes back to the map
  expect(ask).toHaveBeenCalledTimes(2)
  expect(closed).not.toHaveBeenCalled()
  expect(button('Dodaj (1)')).toBeTruthy()
  expect(position()).toBe(1)
  ask.mockReturnValue(true)
  await tap('Nazad')
  expect(ask).toHaveBeenCalledTimes(3) // once, not again when the history moves
  expect(closed).toHaveBeenCalledTimes(1)
  expect(added).not.toHaveBeenCalled()
})

it('a name not found in the group can be searched in all exercises', async () => {
  await tap('Grudi')
  await tap('Prikaži vežbe')
  const search = host.querySelector<HTMLInputElement>('input[type="search"]')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'Veslanje')
    search.dispatchEvent(new Event('input', { bubbles: true }))
  })
  await wait(300) // the search waits for a pause in typing
  await wait()
  expect(host.textContent).toContain('Nema rezultata')
  await tap('Traži „Veslanje“ u svim vežbama')
  expect([...host.querySelectorAll('li label')].map((l) => l.textContent)).toHaveLength(1)
})

it('opens trapezius through the back map, not through shoulders, and lists both primary and secondary exercises', async () => {
  library.rows.push(
    exercise('shrug', 'back', 'Slegovanje ramenima'),
    { ...exercise('upright-row', 'shoulders', 'Veslanje do brade'), kal_categories: [{ muscle: 'back', focus: 'back_thickness', joint: 'compound' }] },
    exercise('lateral-raise', 'shoulders', 'Odručenje'),
  )
  await tap('Ramena')
  expect(button('Trapez')).toBeUndefined()
  await browserBack()
  await tap('Leđa')
  const zone = host.querySelector<SVGGElement>('[aria-label="Trapez"][role="button"]')!
  expect(zone).toBeTruthy()
  await act(async () => zone.dispatchEvent(new MouseEvent('click', { bubbles: true })))
  expect(button('Trapez')?.getAttribute('aria-pressed')).toBe('true')
  await tap('Prikaži vežbe')
  expect(host.textContent).toContain('Slegovanje ramenima')
  expect(host.textContent).toContain('Veslanje do brade')
  expect(host.textContent).not.toContain('Odručenje')
  expect([...host.querySelectorAll('label')].some(l => l.textContent?.trim() === 'Veslanje')).toBe(false)
})

it('shows clarified triceps emphasis labels and keeps the corresponding exercises', async () => {
  library.rows.push(exercise('skull-crusher', 'triceps', 'Francuski potisak'), exercise('rope-pushdown', 'triceps', 'Opružanje na sajli'))
  await tap('Triceps')
  expect(button('Naglasak na medijalnu i lateralnu glavu')).toBeTruthy()
  await tap('Naglasak na dugu glavu')
  await tap('Prikaži vežbe')
  expect(host.textContent).toContain('Francuski potisak')
  expect(host.textContent).not.toContain('Opružanje na sajli')
})
