import { describe, expect, it } from 'vitest'

import { wrapLines } from './marketingImage'

// One unit per character: easy to reason about.
const measure = (text: string) => text.length

describe('text on the advertising pictures', () => {
  it('wraps words into lines that fit', () => {
    expect(wrapLines(measure, 'Snaga · Početnici · Mršavljenje', 12, 3)).toEqual(['Snaga ·', 'Početnici ·', 'Mršavljenje'])
  })

  it('cuts with … when there are more lines than room', () => {
    const lines = wrapLines(measure, 'Marko Petrović Trener Za Snagu I Kondiciju', 14, 2)
    expect(lines).toHaveLength(2)
    expect(lines[1].endsWith('…')).toBe(true)
    expect(lines.every((line) => line.length <= 14)).toBe(true)
  })

  it('keeps a single long word whole rather than losing it', () => {
    expect(wrapLines(measure, 'Supercalifragilistic', 5, 2)).toEqual(['Supercalifragilistic'])
  })

  it('returns nothing for empty text', () => {
    expect(wrapLines(measure, '   ', 10, 2)).toEqual([])
  })
})
