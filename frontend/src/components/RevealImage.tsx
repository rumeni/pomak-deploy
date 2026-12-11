import { useState, type ReactNode } from 'react'

type Props = {
  src: string
  alt: string
  className: string
  imageClassName?: string
  fallback?: ReactNode
  errorFallback?: ReactNode
  loading?: 'lazy' | 'eager'
}

/** Fixed-size placeholder, then a subtle blur-to-sharp reveal on load.
 * No extra image request, cache, or animation when reduced motion is enabled.
 * Key the inner state by source so a new picture cannot inherit an old load/error.
 */
export function RevealImage(props: Props) {
  return <ImageFrame key={props.src} {...props} />
}

function ImageFrame({ src, alt, className, imageClassName = 'object-cover', fallback, errorFallback, loading }: Props) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  return (
    <span className={`relative flex items-center justify-center overflow-hidden ${className}`}>
      {state !== 'ready' && (state === 'failed' ? errorFallback ?? fallback : fallback)}
      {state !== 'failed' && <img
        src={src}
        alt={alt}
        loading={loading}
        decoding="async"
        onLoad={() => setState('ready')}
        onError={() => setState('failed')}
        className={`absolute inset-0 size-full ${imageClassName} motion-safe:transition-[opacity,filter] motion-safe:duration-200 ${state === 'ready' ? 'opacity-100 blur-0' : 'opacity-0 motion-safe:blur-sm'}`}
      />}
    </span>
  )
}
