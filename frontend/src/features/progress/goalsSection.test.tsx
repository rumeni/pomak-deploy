import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { expect, it, vi } from 'vitest'

import type { Goal } from './api'

const query = vi.hoisted(() => ({ data: undefined as Goal[] | undefined, isLoading: false, isError: false }))
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../lib/api', () => ({ errorMessage: () => 'error' }))
vi.mock('./api', () => ({
  useGoals: () => query,
  useCloseGoal: () => ({ isPending: false, isError: false }),
}))

import { GoalsSection } from './GoalsSection'

const render = () => renderToStaticMarkup(<MemoryRouter><GoalsSection /></MemoryRouter>)

it('keeps the create-goal link available while loading or after a request failure', () => {
  Object.assign(query, { data: undefined, isLoading: true, isError: false })
  expect(render()).toContain('progress.newGoal')
  Object.assign(query, { isLoading: false, isError: true })
  expect(render()).toContain('progress.newGoal')
})

it('uses only the empty-state create-goal action when the list is empty', () => {
  Object.assign(query, { data: [], isLoading: false, isError: false })
  const html = render()
  expect(html).toContain('progress.setGoal')
  expect(html).not.toContain('progress.newGoal')
  expect(html.match(/href="\/napredak\/ciljevi\/novi"/g)).toHaveLength(1)
})
