// @vitest-environment happy-dom
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, expect, it, vi } from 'vitest'

vi.mock('../../lib/api', () => ({ api: {} }))

import i18n from '../../i18n'
import type { UnsupportedReason } from './api'
import { NoProposal } from './NoProposal'

const html = (reason: UnsupportedReason, floor?: number) => renderToStaticMarkup(<NoProposal reason={reason} floor={floor} onManual={() => {}} />)

beforeAll(async () => { await i18n.changeLanguage('sr') })

it('warns about a calculation below the floor without offering an own target', () => {
  const shown = html('below_floor', 1200)
  expect(shown).toContain('manje od 1200 kcal dnevno. Toliki unos nije preporučljiv. Posavetuj se sa stručnjakom.')
  expect(shown).not.toContain('Unesi svoj cilj')
})

it('still offers an own target for the other reasons', () => {
  expect(html('age')).toContain('Unesi svoj cilj')
})
