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
    expect(exerciseImages({ slug, name: 'X', muscle: 'chest' })).toEqual({ urls: [`/exercises/${slug}-1.svg`, `/exercises/${slug}-2.svg`], source: 'everkinetic', fallback: null })
  })

  it('RepDB slika koja se ne učita (offline, još nije keširana) ima crtež kao rezervu', () => {
    expect(exerciseImages({ slug: 'bench-press', name: 'Bench', muscle: 'chest' })?.fallback).toEqual(['/exercises/bench-press-1.svg', '/exercises/bench-press-2.svg'])
  })

  it('ilustracija samo za istu vežbu: varijante bez tačnog para ostaju bez nje', () => {
    for (const slug of ['power-clean', 'leg-press-calf-raise', 'alternating-dumbbell-curl', 'single-arm-lateral-raise', 'rope-pushdown', 'machine-lat-pulldown']) {
      expect(REPDB_IMAGES[slug], slug).toBeUndefined()
    }
  })

  it('svaka navedena ilustracija postoji u public/exercises/repdb', () => {
    const files = new Set(Object.keys(import.meta.glob('/public/exercises/repdb/*.webp')))
    const missing = Object.values(REPDB_IMAGES).flat().filter((name) => !files.has(`/public/exercises/repdb/${name}.webp`))
    expect(files.size).toBeGreaterThan(300)
    expect(missing).toEqual([])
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
