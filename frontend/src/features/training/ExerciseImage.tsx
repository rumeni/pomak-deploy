import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { RevealImage } from '../../components/RevealImage'
import { exerciseImages, type WithSlug } from './exerciseImageUrls'

/** Mala sličica vežbe; bez crteža ujednačena ikonica (kardio ili snaga). */
export function ExerciseThumb({ exercise, size = 'md', round = false }: { exercise: WithSlug; size?: 'sm' | 'md' | 'lg'; round?: boolean }) {
  const images = exerciseImages(exercise)
  const urls = images?.urls
  const box = `${size === 'sm' ? 'size-11' : size === 'lg' ? 'size-24' : 'size-14'} ${round ? 'rounded-full' : size === 'sm' ? 'rounded-xl' : size === 'lg' ? 'rounded-3xl' : 'rounded-2xl'}`
  // RepDB pictures carry their own soft backdrop: fill the tile. Line drawings keep a small margin.
  const fit = images?.source === 'repdb' ? 'object-cover scale-[1.12]' : 'object-contain p-0.5'
  return (
    <span className={`${box} flex shrink-0 items-center justify-center overflow-hidden exercise-art ring-1 ring-line/70`} aria-hidden>
      {urls ? (
        <RevealImage src={urls[0]} alt="" loading="lazy" className="size-full" imageClassName={fit} fallback={<FallbackIcon cardio={exercise.muscle === 'cardio'} />}
          errorFallback={images?.fallback
            ? <RevealImage src={images.fallback[0]} alt="" className="size-full" imageClassName="object-contain p-0.5" fallback={<FallbackIcon cardio={exercise.muscle === 'cardio'} />} />
            : <FallbackIcon cardio={exercise.muscle === 'cardio'} />} />
      ) : (
        <FallbackIcon cardio={exercise.muscle === 'cardio'} />
      )}
    </span>
  )
}

function FallbackIcon({ cardio }: { cardio: boolean }) {
  return (
    <svg viewBox="0 0 24 24" className="size-6 text-[#0f7a4e]" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      {cardio ? (
        <path d="M3 12h4l2-5 4 10 2-5h6" />
      ) : (
        <path d="M6.5 6.5v11M17.5 6.5v11M3.5 9v6M20.5 9v6M6.5 12h11" />
      )}
    </svg>
  )
}

/**
 * Crtež vežbe: početni i završni položaj se smenjuju (kao kratka animacija). Ko ne želi animacije
 * (podešavanje telefona) vidi oba položaja jedan pored drugog.
 */
export function ExerciseDemo({ exercise, compact = false }: { exercise: WithSlug; compact?: boolean }) {
  const { t } = useTranslation()
  const found = exerciseImages(exercise)
  // A RepDB picture that cannot load (offline, never cached) gives way to the precached drawing;
  // when there is none, or it fails too, a short note replaces the broken figure.
  const [stage, setStage] = useState<'primary' | 'fallback' | 'none'>('primary')
  // Both positions fail together offline: an error from pictures no longer on screen changes nothing.
  const failed = (from: typeof stage) => () =>
    setStage((now) => (now !== from ? now : from === 'primary' && found?.fallback ? 'fallback' : 'none'))
  const images = stage === 'fallback' && found?.fallback ? { urls: found.fallback, source: 'everkinetic' as const, fallback: null } : found
  const urls = images?.urls ?? null
  const [frame, setFrame] = useState(0)
  const [reduced] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)

  // One picture (a held position) has nothing to alternate with.
  const animated = !!urls && urls.length > 1
  useEffect(() => {
    if (!animated || reduced) return
    const id = setInterval(() => setFrame((f) => 1 - f), 1100)
    return () => clearInterval(id)
  }, [animated, reduced])

  if (!urls) return null
  if (stage === 'none') return <p className="rounded-2xl bg-brand-soft px-4 py-3 text-sm text-muted">{t('exerciseInfo.noImage')}</p>
  return (
    <figure className="flex flex-col gap-1">
      <div className="exercise-art overflow-hidden rounded-2xl ring-1 ring-line/60">
        {reduced && animated ? (
          <div className="grid grid-cols-2">
            {urls.map((u) => (
              <img key={u} src={u} alt="" onError={failed(stage)} className="aspect-square w-full object-contain p-2" />
            ))}
          </div>
        ) : (
          <div className={`relative mx-auto aspect-square w-full ${compact ? 'max-w-44' : 'max-w-72'}`}>
            {urls.map((u, i) => (
              <img
                key={u}
                src={u}
                onError={failed(stage)}
                alt={i === 0 ? t('exerciseInfo.startPosition', { name: exercise.name }) : t('exerciseInfo.endPosition', { name: exercise.name })}
                className={`absolute inset-0 size-full ${images?.source === 'repdb' ? 'object-cover' : 'object-contain p-2'} transition-opacity duration-300 ${frame === i ? 'opacity-100' : 'opacity-0'}`}
              />
            ))}
          </div>
        )}
      </div>
      <figcaption className="text-xs text-muted">
        {images?.source === 'repdb' ? (
          <a href="https://repdb.co" target="_blank" rel="noreferrer" className="underline">{t('exerciseInfo.creditRepdb')}</a>
        ) : (
          <>
            {t('exerciseInfo.credit')}{' '}
            <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer" className="underline">
              CC BY-SA 4.0
            </a>
          </>
        )}
      </figcaption>
    </figure>
  )
}
