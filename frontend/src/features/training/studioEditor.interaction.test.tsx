// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Routine } from './api'

const fixture = vi.hoisted(() => ({ routine: null as Routine | null, save: vi.fn() }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: { id: 'u1' } }) }))
vi.mock('../../lib/api', () => ({ errorMessage: String }))
vi.mock('../../components/LanguageMenu', () => ({ LanguageMenu: () => null }))
vi.mock('./ExercisePicker', () => ({ ExercisePicker: () => null }))
vi.mock('./ExerciseHeading', () => ({ ExerciseHeading: () => null }))
vi.mock('./api', () => ({
  useRoutine: () => ({ data: fixture.routine }),
  useSaveRoutine: () => ({ mutate: fixture.save, isPending: false }),
  useDeleteRoutine: () => ({ isPending: false }),
  useDuplicateRoutine: () => ({ isPending: false }),
}))

import { RoutineEditorPage } from './RoutineEditorPage'

let host: HTMLDivElement
let root: Root
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  fixture.save.mockClear()
  fixture.routine = {
    id: 'r', name: 'Workout', notes: '', created_at: '', updated_at: 'revision',
    exercises: [{
      exercise: { id: 'e', name: 'Bench', aliases: '', equipment: 'barbell', measurement: 'weight_reps', load_mode: 'total', muscle: 'chest', instructions: '', is_custom: false },
      rest_seconds: 90, notes: '',
      sets: [8, 8, 10].map(reps => ({ set_type: 'working', reps_min: reps, reps_max: reps, weight_kg: '40', duration_seconds: null, distance_m: null, rpe: null })),
    }],
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  act(() => root.render(<MemoryRouter initialEntries={['/trening/rutine/r']}><Routes><Route path="/trening/rutine/:id" element={<RoutineEditorPage />} /></Routes></MemoryRouter>))
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})
const repInputs = () => [...host.querySelectorAll<HTMLInputElement>('input[aria-label="routine.colReps"]')]
const button = (label: string) => [...host.querySelectorAll('button')].find(b => b.textContent?.trim() === label)!
const type = (el: HTMLInputElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
})

describe('Training Studio individual sets', () => {
  it('keeps the same focused field while targets temporarily match, and saves the intended value', () => {
    const last = repInputs()[2]
    last.focus()
    type(last, '8')
    expect(repInputs()).toHaveLength(3)
    expect(repInputs()[2]).toBe(last)
    expect(document.activeElement).toBe(last)
    type(last, '80')
    expect(repInputs().map(el => el.value)).toEqual(['8', '8', '80'])
    act(() => button('common.save').click())
    expect(fixture.save.mock.calls[0][0].body.exercises[0].sets.map((s: { reps_min: number }) => s.reps_min)).toEqual([8, 8, 80])
  })
  it('returns to shared entry only on an explicit click when values match', () => {
    type(repInputs()[2], '8')
    expect(repInputs()).toHaveLength(3)
    act(() => button('routine.studioSimple').click())
    expect(repInputs()).toHaveLength(0)
    expect(host.textContent).toContain('routine.studioSharedHint')
    act(() => button('routine.studioDetails').click())
    expect(repInputs().map(el => el.value)).toEqual(['8', '8', '8'])
  })
})


describe('Training Studio rest prescription', () => {
  it('displays imported null as unspecified and preserves null, zero and a timed rest in the save payload', () => {
    fixture.routine!.exercises[0].rest_seconds = null
    act(() => root.render(<MemoryRouter key="imported" initialEntries={['/trening/rutine/r']}><Routes><Route path="/trening/rutine/:id" element={<RoutineEditorPage />} /></Routes></MemoryRouter>))
    const rest = [...host.querySelectorAll('select')].find(el => [...el.options].some(o => o.text === 'routine.restUnspecified'))!
    expect(rest.value).toBe('')
    expect(rest.options[rest.selectedIndex].text).toBe('routine.restUnspecified')
    const change = (value: string) => act(() => {
      rest.selectedIndex = [...rest.options].findIndex(option => option.value === value)
      rest.dispatchEvent(new Event('change', { bubbles: true }))
    })
    const saveRest = () => {
      act(() => button('common.save').click())
      return fixture.save.mock.lastCall![0].body.exercises[0].rest_seconds
    }
    expect(saveRest()).toBeNull()
    change('0')
    expect(rest.value).toBe('0')
    expect(rest.options[rest.selectedIndex].text).toBe('routine.noRest')
    expect(saveRest()).toBe(0)
    change('120')
    expect(saveRest()).toBe(120)
    change('')
    expect(saveRest()).toBeNull()
  })
})
