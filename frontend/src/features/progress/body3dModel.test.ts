import { describe, expect, it } from 'vitest'

import { morphWeights, parseBodyMesh, shapedPositions, sliders } from './body3dModel'

const man = { sex: 'male' as const, heightCm: 180, ageYears: 35 }

describe('the 3D body model', () => {
  it('blends like MakeHuman: the weights of the eight shapes add up with the base', () => {
    const w = morphWeights(0.5, 0.5)
    expect(Object.values(w).every((x) => x === 0)).toBe(true)   // average/average is the base
    const heavy = morphWeights(0.5, 1)
    expect(heavy['averagemuscle-maxweight']).toBe(1)
    const mix = morphWeights(0.75, 0.25)
    expect(mix['maxmuscle-minweight']).toBeCloseTo(0.25, 5)
    expect(mix['averagemuscle-averageweight']).toBeUndefined()
  })

  it('more fat moves "weight", a strong lean body moves "muscle", and a heavy untrained one does not look muscular', () => {
    const lean = sliders({ ...man, weightKg: 78, fatKg: 8 })
    const average = sliders({ ...man, weightKg: 85, fatKg: 17 })
    const heavy = sliders({ ...man, weightKg: 118, fatKg: 42 })
    expect(lean.weight).toBeLessThan(average.weight)
    expect(average.weight).toBeLessThan(heavy.weight)
    expect(lean.muscle).toBeGreaterThan(0.75)
    expect(heavy.muscle).toBeLessThan(lean.muscle)
    for (const s of [lean, average, heavy]) {
      expect(s.weight).toBeGreaterThanOrEqual(0); expect(s.weight).toBeLessThanOrEqual(1)
      expect(s.muscle).toBeGreaterThanOrEqual(0); expect(s.muscle).toBeLessThanOrEqual(1)
    }
  })

  it('reads the compact model file and shapes it', () => {
    // Two vertices, one triangle (padded), one shape target.
    const base = new Float32Array([0, 0, 0, 1, 2, 3])
    const indices = new Uint16Array([0, 1, 0])
    const morph = new Int16Array([0, 32767, 0, 0, 0, -32767])
    const buffer = new Uint8Array(base.byteLength + indices.byteLength + morph.byteLength)
    buffer.set(new Uint8Array(base.buffer), 0)
    buffer.set(new Uint8Array(indices.buffer), base.byteLength)
    buffer.set(new Uint8Array(morph.buffer), base.byteLength + indices.byteLength)
    const mesh = parseBodyMesh({ vertices: 2, indices: 3, height: 3, minY: 0, morphs: [{ name: 'averagemuscle-maxweight', scale: 2 / 32767 }] }, buffer.buffer)
    expect(Array.from(mesh.indices)).toEqual([0, 1, 0])
    expect(Array.from(shapedPositions(mesh, { muscle: 0.5, weight: 0.5 }))).toEqual([0, 0, 0, 1, 2, 3])
    const shaped = shapedPositions(mesh, { muscle: 0.5, weight: 1 })
    expect(shaped[1]).toBeCloseTo(2, 4)
    expect(shaped[5]).toBeCloseTo(1, 4)
  })

  it('rejects a truncated file or a description that does not match, so the flat outline shows', () => {
    const meta = { vertices: 2, indices: 3, height: 3, minY: 0, morphs: [{ name: 'averagemuscle-maxweight', scale: 1e-4 }] }
    const full = 2 * 12 + 3 * 2 + 2 * 6
    expect(() => parseBodyMesh(meta, new ArrayBuffer(full - 2))).toThrow(/size/)
    expect(() => parseBodyMesh({ ...meta, vertices: 0 }, new ArrayBuffer(full))).toThrow(/counts/)
    expect(() => parseBodyMesh({ ...meta, indices: 4 }, new ArrayBuffer(full))).toThrow(/counts/)
    expect(() => parseBodyMesh({ ...meta, morphs: [{ name: 'x', scale: Number.NaN }] }, new ArrayBuffer(full))).toThrow(/morphs/)
    expect(() => parseBodyMesh(undefined, new ArrayBuffer(full))).toThrow()
    // An index pointing past the vertices.
    const buffer = new ArrayBuffer(full)
    new Uint16Array(buffer, 24, 3).set([0, 1, 9])
    expect(() => parseBodyMesh(meta, buffer)).toThrow(/index/)
  })
})
