// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { beforeAll, expect, it, vi } from 'vitest'

import type { Target } from './api'

vi.mock('../../lib/api', () => ({ api: {} }))
const saved: Target = {
  valid_from: '2026-01-01', mode: 'app', kcal: 1340, protein_g: 84, carbs_g: 134, fat_g: 52, method: 'msj-v5', created_at: '',
  inputs: { sex: 'female', age: 30, height_cm: 165, weight_kg: 65, weight_date: '2026-01-01', activity: 'sedentary', goal: 'fat_loss', pace: 0, training_experience: 'beginner' },
  explanation: { bmr: 1370, activity_factor: 1.2, tdee: 1644, daily_adjustment: -300, weekly_change_kg: -0.27, floor: 1200, protein_g_per_kg: 1.29, fat_g_per_kg: 0.8, fat_share: 0.35 },
}
vi.mock('./api', async (original) => ({ ...(await original<typeof import('./api')>()), useTargets: () => ({ data: [saved], isLoading: false, isError: false }) }))

import i18n from '../../i18n'
import { TargetPage } from './TargetPage'

beforeAll(async () => { await i18n.changeLanguage('sr') })

it('shows the target and its values, not the coefficients or how it was calculated', () => {
  const html = renderToStaticMarkup(<MemoryRouter><TargetPage /></MemoryRouter>)
  expect(html).toContain('1340')
  expect(html).toContain('P 84 g · UH 134 g · M 52 g')
  for (const hidden of ['g/kg', 'BMI', 'msj-v5', 'Bazalna', 'Kako je izračunato']) expect(html).not.toContain(hidden)
})
