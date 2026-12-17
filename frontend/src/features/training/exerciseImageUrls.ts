import type { Exercise } from './api'
import { REPDB_IMAGES } from './exerciseIllustrations'
import { EXERCISE_IMAGE_SLUGS } from './exerciseImages'

export type WithSlug = Pick<Exercise, 'name' | 'muscle'> & { slug?: string | null }

export type ImageSource = 'repdb' | 'everkinetic'

/**
 * Pictures of a library exercise: RepDB colour illustrations first (start and end position, or a
 * single picture), else the Everkinetic line drawings; null when the exercise has neither.
 */
export function exerciseImages(exercise: WithSlug): { urls: string[]; source: ImageSource; fallback: string[] | null } | null {
  const slug = exercise.slug
  if (!slug) return null
  const base = `${import.meta.env.BASE_URL}exercises/${slug}`
  const drawings = EXERCISE_IMAGE_SLUGS.has(slug) ? [`${base}-1.svg`, `${base}-2.svg`] : null
  const repdb = REPDB_IMAGES[slug]
  // RepDB pictures are cached when first seen (not precached); offline before that, the precached
  // drawing (if any) stands in.
  if (repdb) return { urls: repdb.map((name) => `${import.meta.env.BASE_URL}exercises/repdb/${name}.webp`), source: 'repdb', fallback: drawings }
  return drawings && { urls: drawings, source: 'everkinetic', fallback: null }
}

/** Just the picture URLs (first one is the thumbnail), or null. */
export function exerciseImageUrls(exercise: WithSlug): string[] | null {
  return exerciseImages(exercise)?.urls ?? null
}
