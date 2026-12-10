// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/api', () => ({
  api: { post: vi.fn().mockResolvedValue({ data: {} }), delete: vi.fn().mockResolvedValue({ data: {} }) },
}))

const { useCreateSavedMeal, useDeleteSavedMeal } = await import('./api')
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const CHOICES = ['personal-plan-saved-meals', 'owner', 'session', 'en']
const WEEK = ['personal-meal-plan', 'owner', 'session', '2026-12-07']
const DIARY = ['saved-meals', 'en']
let qc: QueryClient
let root: Root
type Mutations = { create: ReturnType<typeof useCreateSavedMeal>; remove: ReturnType<typeof useDeleteSavedMeal> }
const probe: { current?: Mutations } = {}

function Probe() {
  const create = useCreateSavedMeal()
  const remove = useDeleteSavedMeal()
  useEffect(() => { probe.current = { create, remove } })
  return null
}

beforeEach(() => {
  qc = new QueryClient()
  for (const key of [CHOICES, WEEK, DIARY]) qc.setQueryData(key, [])
  root = createRoot(document.createElement('div'))
  act(() => root.render(<QueryClientProvider client={qc}><Probe /></QueryClientProvider>))
})

afterEach(() => { act(() => root.unmount()); qc.clear() })

describe('weekly planner cache', () => {
  it('refreshes choices when a new meal is saved', async () => {
    await act(async () => { await probe.current!.create.mutateAsync({ id: 'meal', name: 'Lunch', items: [] }) })
    expect(qc.getQueryState(CHOICES)?.isInvalidated).toBe(true)
    expect(qc.getQueryState(DIARY)?.isInvalidated).toBe(true)
  })

  it('refreshes choices and planned slots after deletion', async () => {
    await act(async () => { await probe.current!.remove.mutateAsync('meal') })
    for (const key of [CHOICES, WEEK, DIARY]) expect(qc.getQueryState(key)?.isInvalidated).toBe(true)
  })
})
