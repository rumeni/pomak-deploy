import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))
// ProgressPage reads the profile to compute BMI; keep this notice test independent of auth boot.
vi.mock('../../lib/auth', () => ({ useAuth: () => ({ me: null }) }))
const stats = vi.hoisted(() => ({ lifts: [] as unknown[] }))
vi.mock('./api', () => ({
  MEASUREMENT_KINDS: ['weight', 'waist'],
  RETIRED_MEASUREMENT_KINDS: ['neck'],
  useMeasurementKinds: () => ['weight', 'waist'],
  usePerformedExercises: () => ({ data: [], isLoading: false, isError: false }),
  useMeasurements: () => ({ data: [], isLoading: false, isError: false }),
  useGoals: () => ({ data: [] }),
  useStats: () => ({ data: { top_lifts: stats.lifts } }),
  useWeek: () => ({ data: undefined }),
}))
vi.mock('./streakApi', () => ({ useStreak: () => ({}) }))
vi.mock('../workout/outbox', () => ({ usePendingSessions: () => [] }))
vi.mock('../../lib/currentUser', () => ({ getCurrentUserId: () => 'u' }))
vi.mock('./GoalsSection', () => ({ GoalsSection: () => <div>goals-list</div> }))
vi.mock('../coach/MyCoachTasks', () => ({ GoalSuggestions: () => null }))
vi.mock('./BmiPanel', () => ({ BmiPanel: () => null }))
vi.mock('./WeightEntry', () => ({ WeightSheet: () => null }))
vi.mock('./WeeklyGoal', () => ({ WeeklyStreakSection: () => <div>weekly-streak</div> }))
vi.mock('../../components/LanguageMenu', () => ({ LanguageMenu: () => null }))
vi.mock('../training/ExerciseImage', () => ({ ExerciseThumb: () => null }))
vi.mock('../../components/LineChart', () => ({ LineChart: () => null }))

import { ProgressPage } from './ProgressPage'

describe('goal conflict notice on the progress list', () => {
  it('shows a visible alert about edits not being saved after a 409 redirect', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={[{ pathname: '/napredak', state: { goalConflictNotice: true } }]}>
        <ProgressPage />
      </MemoryRouter>,
    )
    expect(html).toContain('role="alert"')
    expect(html).toContain('progress.goalConflictNotice')
    expect(html).toContain('goals-list')
  })

  it('does not replay a consumed conflict notice after location state has been cleared', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={[{ pathname: '/napredak', state: null }]}>
        <ProgressPage />
      </MemoryRouter>,
    )
    expect(html).not.toContain('role="alert"')
    expect(html).not.toContain('progress.goalConflictNotice')
  })

  it('does not show the conflict alert on a normal visit', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/napredak']}>
        <ProgressPage />
      </MemoryRouter>,
    )
    expect(html).not.toContain('role="alert"')
    expect(html).not.toContain('progress.goalConflictNotice')
  })
})

describe('the progress overview', () => {
  it('shows new records and leads to everything else in a short list', () => {
    stats.lifts = [
      { exercise_id: 'sq', exercise: 'Čučanj', weight_kg: '100.00', reps: 5, date: '2026-12-12', personal_best: true },
      { exercise_id: 'bp', exercise: 'Potisak', weight_kg: '70.00', reps: 5, date: '2026-12-10', personal_best: false },
      { exercise_id: 'db', exercise: 'Kosi potisak bučicama', weight_kg: '24.00', reps: 8, date: '2026-12-11', personal_best: true, per_side: true },
    ]
    const html = renderToStaticMarkup(<MemoryRouter><ProgressPage /></MemoryRouter>)
    expect(html).toContain('Čučanj')
    expect(html).not.toContain('>Potisak<')
    expect(html).toMatch(/24 kg stats\.perSide/)
    for (const to of ['/napredak/nedelja', '/napredak/statistika', '/napredak/vezbe', '/napredak/ciljevi', '/napredak/merenja']) expect(html).toContain(`href="${to}"`)
    expect(html).not.toContain('goals-list')
  })
})
