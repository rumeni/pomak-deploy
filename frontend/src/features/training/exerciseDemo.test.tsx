// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import i18n from '../../i18n'
import { ExerciseDemo } from './ExerciseImage'
import { REPDB_IMAGES } from './exerciseIllustrations'
import { EXERCISE_IMAGE_SLUGS } from './exerciseImages'

let host: HTMLDivElement
let root: Root
const sources = () => [...host.querySelectorAll('img')].map((img) => img.getAttribute('src'))
const failAll = async () => {
  await act(async () => { host.querySelectorAll('img').forEach((img) => img.dispatchEvent(new Event('error'))) })
}
const render = async (slug: string) => {
  await act(async () => root.render(<ExerciseDemo exercise={{ slug, name: 'X', muscle: 'chest' }} />))
}

beforeAll(async () => { await i18n.changeLanguage('sr') })
beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
})

describe('exercise picture that cannot load (offline, not cached yet)', () => {
  it('falls back to the precached drawing, and to a short note if that fails too', async () => {
    await render('bench-press')
    expect(sources().every((src) => src?.includes('/exercises/repdb/'))).toBe(true)
    await failAll()
    expect(sources()).toEqual(['/exercises/bench-press-1.svg', '/exercises/bench-press-2.svg'])
    await failAll()
    expect(host.querySelector('img')).toBeNull()
    expect(host.textContent).toContain(i18n.t('exerciseInfo.noImage'))
  })

  it('without a drawing shows the note at once instead of a broken figure', async () => {
    const slug = Object.keys(REPDB_IMAGES).find((s) => !EXERCISE_IMAGE_SLUGS.has(s))!
    await render(slug)
    expect(host.querySelector('img')).not.toBeNull()
    await failAll()
    expect(host.querySelector('img')).toBeNull()
    expect(host.querySelector('figure')).toBeNull()
    expect(host.textContent).toContain(i18n.t('exerciseInfo.noImage'))
  })
})
