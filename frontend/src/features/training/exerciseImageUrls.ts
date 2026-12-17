import type { Exercise } from './api'
import { REPDB_IMAGES } from './exerciseIllustrations'
import { EXERCISE_IMAGE_SLUGS } from './exerciseImages'

export type WithSlug = Pick<Exercise, 'name' | 'muscle'> & { slug?: string | null }

export type ImageSource = 'repdb' | 'everkinetic'

/**
 * Pictures of a library exercise: RepDB colour illustrations first (start and end position, or a
 * single picture), else the Everkinetic line drawings; null when the exercise has neither.
 */
export function exerciseImages(exercise: WithSlug): { urls: string[]; source: ImageSource } | null {
  const slug = exercise.slug
  if (!slug) return null
  const repdb = REPDB_IMAGES[slug]
  if (repdb) return { urls: repdb.map((name) => `${import.meta.env.BASE_URL}exercises/repdb/${name}.webp`), source: 'repdb' }
  if (!EXERCISE_IMAGE_SLUGS.has(slug)) return null
  const base = `${import.meta.env.BASE_URL}exercises/${slug}`
  return { urls: [`${base}-1.svg`, `${base}-2.svg`], source: 'everkinetic' }
}

/** Just the picture URLs (first one is the thumbnail), or null. */
export function exerciseImageUrls(exercise: WithSlug): string[] | null {
  return exerciseImages(exercise)?.urls ?? null
}
