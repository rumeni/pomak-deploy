import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))
vi.mock('../../lib/format', () => ({ formatDecimal: String, toISODate: () => '2026-12-10' }))

import { BmiPreview } from './BmiPreview'

describe('body-data BMI preview', () => {
  it('shows the number and screening note, not the category', () => {
    const markup = renderToStaticMarkup(<BmiPreview weightKg={80} heightCm={170} birthDate="1986-01-01" />)
    expect(markup).toContain('27.6')
    expect(markup).toContain('progress.bmiNote')
    expect(markup).not.toContain('progress.bmiCategory')
  })

  it('hides the preview for incomplete inputs', () => {
    expect(renderToStaticMarkup(<BmiPreview weightKg={null} heightCm={170} birthDate="1986-01-01" />)).toBe('')
  })
})
