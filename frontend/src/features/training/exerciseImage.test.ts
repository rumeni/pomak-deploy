import { describe, expect, it } from 'vitest'

import { exerciseImages, exerciseImageUrls } from './exerciseImageUrls'
import { REPDB_IMAGES } from './exerciseIllustrations'
import { EXERCISE_IMAGE_SLUGS } from './exerciseImages'

describe('exerciseImageUrls', () => {
  it('RepDB ilustracija ima prednost: početni i završni položaj', () => {
    expect(exerciseImageUrls({ slug: 'bench-press', name: 'Bench', muscle: 'chest' })).toEqual(['/exercises/repdb/bench-press-start.webp', '/exercises/repdb/bench-press-peak.webp'])
    expect(exerciseImages({ slug: 'bench-press', name: 'Bench', muscle: 'chest' })?.source).toBe('repdb')
  })

  it('bez RepDB ilustracije ostaje Everkinetic crtež', () => {
    const slug = [...EXERCISE_IMAGE_SLUGS].find((s) => !REPDB_IMAGES[s])!
    expect(exerciseImages({ slug, name: 'X', muscle: 'chest' })).toEqual({ urls: [`/exercises/${slug}-1.svg`, `/exercises/${slug}-2.svg`], source: 'everkinetic' })
  })

  it('lična vežba, vežba bez crteža i stari zapis bez sluga nemaju sliku', () => {
    expect(exerciseImageUrls({ slug: null, name: 'Moja', muscle: 'legs' })).toBeNull()
    expect(exerciseImageUrls({ slug: 'treadmill-run', name: 'Traka', muscle: 'cardio' })).toBeNull()
    expect(exerciseImageUrls({ name: 'Stara', muscle: 'chest' })).toBeNull()
  })

  it('crteži postoje za 78 vežbi', () => {
    expect(EXERCISE_IMAGE_SLUGS.size).toBe(78)
  })
})
