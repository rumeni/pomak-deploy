import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { ActionFeedback } from './ActionFeedback'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }))

describe('Pomak action feedback', () => {
  it('distinguishes queued local persistence from a server confirmation', () => {
    const queued = renderToStaticMarkup(<ActionFeedback message="Food added" kind="queued" detail="Saved on device" />)
    const confirmed = renderToStaticMarkup(<ActionFeedback message="Plan published" />)
    expect(queued).toContain('role="status"')
    expect(queued).toContain('Saved on device')
    expect(queued).toContain('<circle')
    expect(confirmed).toContain('m5 12 4 4L19 6')
    expect(confirmed).not.toContain('Saved on device')
  })
  it('keeps errors accessible and allows dismissal', () => {
    const html = renderToStaticMarkup(<ActionFeedback message="Could not save" kind="error" floating onDismiss={() => {}} />)
    expect(html).toContain('role="alert"')
    expect(html).toContain('Could not save')
    expect(html).toContain('feedback.dismiss')
  })
})
