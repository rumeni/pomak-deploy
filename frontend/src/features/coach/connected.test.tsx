import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key.replace('coach.shared.', '') }) }))
vi.mock('./api', () => ({ useCoachDashboard: () => ({ data: undefined }) }))
vi.mock('./pictures', () => ({ coachPhotoPath: () => null }))
vi.mock('./Avatar', () => ({ Avatar: () => null }))

import type { Connection } from './api'
import { SharedLine } from './Connected'

const connection = { share_measurements: true, share_nutrition: false } as Connection

describe('what is shared', () => {
  it('names what the coach sees and what not, in the words of each side', () => {
    expect(renderToStaticMarkup(<SharedLine connection={connection} who="coach" />).replace(/<[^>]+>/g, ''))
      .toBe('coachSees workouts, share_measurements · coachDoesNotSee share_nutrition, share_readiness')
    expect(renderToStaticMarkup(<SharedLine connection={{ ...connection, share_nutrition: true, share_readiness: true }} who="client" />).replace(/<[^>]+>/g, ''))
      .toBe('clientShares workouts, share_measurements, share_nutrition, share_readiness')
  })
})
