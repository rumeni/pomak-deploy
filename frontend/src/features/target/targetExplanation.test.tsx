// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../../lib/api', () => ({ api: {} }))

import i18n from '../../i18n'
import type { Explanation, TargetInputs } from './api'
import { TargetExplanation } from './TargetExplanation'

const inputs: TargetInputs = {
  sex: 'female', age: 30, height_cm: 168, weight_kg: 65, weight_date: '2026-12-13', activity: 'moderate', goal: 'maintenance', pace: 0, training_experience: 'beginner',
}
const base: Explanation = {
  bmr: 1389, activity_factor: 1.55, tdee: 2153, daily_adjustment: 0, weekly_change_kg: 0, floor: 1200,
  protein_g_per_kg: 1.2, fat_g_per_kg: 1.2, fat_share: 0.33,
}
const html = (extra: Partial<Explanation>) => renderToStaticMarkup(
  <TargetExplanation kcal={2150} protein={78} carbs={284} fat={78} inputs={inputs} explanation={{ ...base, ...extra }} />,
)

describe('why this fat coefficient', () => {
  beforeAll(async () => { await i18n.changeLanguage('sr') })

  it('names the BMI and the coefficient it selects', () => {
    expect(html({ fat_bmi_tier: 'high', bmi: 23.03 })).toMatch(/23,03 \(ispod 25\), pa važi najveći/)
    expect(html({ fat_bmi_tier: 'middle', bmi: 28.5 })).toMatch(/28,5 \(od 25 do 28,5\), pa važi srednji/)
    expect(html({ fat_bmi_tier: 'low', bmi: 28.51 })).toMatch(/28,51 \(preko 28,5\), pa važi najmanji/)
  })

  it('keeps the explanation of targets saved with the earlier method', () => {
    const saved = html({ fat_large_loss: true })
    expect(saved).toContain('preko 10 kg')
    expect(saved).not.toContain('BMI')
  })
})
