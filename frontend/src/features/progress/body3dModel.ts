/**
 * The 3D body model (MakeHuman, CC0; built by tools/body3d/build_body_model.py) and how a
 * measured or projected body drives its shape. No React and no three.js here.
 */

import { composition, type BodyInput } from './bodyModel'

export interface BodyMesh {
  vertices: number
  base: Float32Array
  indices: Uint16Array
  /** Shape targets keyed "<muscle>muscle-<weight>weight" (min | average | max). */
  morphs: Record<string, Float32Array>
  height: number
  minY: number
}

interface Meta {
  vertices: number
  indices: number
  height: number
  minY: number
  morphs: { name: string; scale: number }[]
}

const cache = new Map<string, Promise<BodyMesh>>()

/** Loads one sex's model once per session (about 0,4 MB compressed). */
export function loadBodyMesh(sex: 'male' | 'female', base = '/body3d'): Promise<BodyMesh> {
  const key = `${base}/${sex}`
  if (!cache.has(key)) {
    cache.set(key, (async () => {
      const [metaAll, buffer] = await Promise.all([
        fetch(`${base}/meta.json`).then((r) => { if (!r.ok) throw new Error('body model'); return r.json() as Promise<Record<string, Meta>> }),
        fetch(`${base}/${sex}.bin`).then((r) => { if (!r.ok) throw new Error('body model'); return r.arrayBuffer() }),
      ])
      return parseBodyMesh(metaAll[sex], buffer)
    })().catch((e) => { cache.delete(key); throw e }))
  }
  return cache.get(key)!
}

const MAX_VERTICES = 65_535  // indices are uint16
const MAX_INDICES = 1_000_000

/** Rejects (so the flat outline shows) a model file that does not match its description. */
function validate(meta: Meta | undefined, buffer: ArrayBuffer): asserts meta is Meta {
  const int = (v: unknown, max: number) => Number.isInteger(v) && (v as number) > 0 && (v as number) <= max
  if (!meta || !int(meta.vertices, MAX_VERTICES) || !int(meta.indices, MAX_INDICES) || meta.indices % 3 !== 0) throw new Error('body model: counts')
  if (!Number.isFinite(meta.height) || meta.height <= 0 || !Number.isFinite(meta.minY) || !Array.isArray(meta.morphs) || meta.morphs.length > 16) throw new Error('body model: meta')
  if (meta.morphs.some((m) => typeof m?.name !== 'string' || !Number.isFinite(m.scale) || m.scale <= 0)) throw new Error('body model: morphs')
  const expected = meta.vertices * 12 + meta.indices * 2 + meta.morphs.length * meta.vertices * 6
  if (buffer.byteLength !== expected) throw new Error('body model: size')
}

export function parseBodyMesh(meta: Meta | undefined, buffer: ArrayBuffer): BodyMesh {
  validate(meta, buffer)
  const n = meta.vertices * 3
  let offset = 0
  const base = new Float32Array(buffer.slice(offset, offset + n * 4)); offset += n * 4
  const indices = new Uint16Array(buffer.slice(offset, offset + meta.indices * 2)); offset += meta.indices * 2
  for (let i = 0; i < indices.length; i++) if (indices[i] >= meta.vertices) throw new Error('body model: index')
  for (let i = 0; i < base.length; i++) if (!Number.isFinite(base[i])) throw new Error('body model: positions')
  const morphs: Record<string, Float32Array> = {}
  for (const { name, scale } of meta.morphs) {
    const q = new Int16Array(buffer.slice(offset, offset + n * 2)); offset += n * 2
    const d = new Float32Array(n)
    for (let i = 0; i < n; i++) d[i] = q[i] * scale
    morphs[name] = d
  }
  return { vertices: meta.vertices, base, indices, morphs, height: meta.height, minY: meta.minY }
}

const LEVELS = ['min', 'average', 'max'] as const

/** MakeHuman's blending: each slider (0…1, 0,5 average) spreads over min / average / max. */
function spread(value: number): Record<(typeof LEVELS)[number], number> {
  return { min: Math.max(0, 1 - 2 * value), average: 1 - Math.abs(2 * value - 1), max: Math.max(0, 2 * value - 1) }
}

export function morphWeights(muscle: number, weight: number): Record<string, number> {
  const m = spread(Math.min(1, Math.max(0, muscle)))
  const w = spread(Math.min(1, Math.max(0, weight)))
  const out: Record<string, number> = {}
  for (const a of LEVELS) for (const b of LEVELS) {
    if (a === 'average' && b === 'average') continue
    out[`${a}muscle-${b}weight`] = m[a] * w[b]
  }
  return out
}

// A reference body: BMI 22, 18 % fat for men and 28 % for women (as in bodyModel).
const REF_FAT = { male: 0.18, female: 0.28 }
// Usual fat-free mass index for a fat percentage: heavier people carry more lean mass (water,
// organs, the muscle needed to move the weight) without looking muscular.
const FFMI_BASE = { male: { at: 15, ffmi: 18, slope: 0.2 }, female: { at: 25, ffmi: 14.5, slope: 0.15 } }

/**
 * The model's sliders for a body. "Weight" follows fat mass against a reference body (doubling
 * it moves the slider half its range). "Muscle" follows the fat-free mass index against what is
 * usual at that fat percentage, so a strong lean person and a heavy untrained one look different.
 */
export function sliders(body: BodyInput): { muscle: number; weight: number } {
  const c = composition(body)
  const m2 = (body.heightCm / 100) ** 2
  const refFat = 22 * m2 * REF_FAT[body.sex]
  const ffmi = c.leanKg / m2
  const usual = FFMI_BASE[body.sex]
  const expected = usual.ffmi + usual.slope * (c.fatPct - usual.at)
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  return {
    weight: clamp(0.5 + 0.5 * Math.log2(Math.max(0.05, c.fatKg) / refFat)),
    muscle: clamp(0.5 + (ffmi - expected) / 8),
  }
}

/** The mesh's positions for given sliders (base plus weighted targets), in model units. */
export function shapedPositions(mesh: BodyMesh, s: { muscle: number; weight: number }, out?: Float32Array): Float32Array {
  const pos = out ?? new Float32Array(mesh.base.length)
  pos.set(mesh.base)
  for (const [name, factor] of Object.entries(morphWeights(s.muscle, s.weight))) {
    if (!factor) continue
    const d = mesh.morphs[name]
    if (!d) continue
    for (let i = 0; i < pos.length; i++) pos[i] += d[i] * factor
  }
  return pos
}
