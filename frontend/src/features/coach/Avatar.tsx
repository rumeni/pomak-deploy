import { RevealImage } from '../../components/RevealImage'
import { usePictureUrl } from './pictures'
import { initials } from './workspace'

/** A picture in a circle when there is one (`photo`: its API path), otherwise initials. */
export function Avatar({ name, muted = false, size = 'md', photo = null }: {
  name: string
  muted?: boolean
  size?: 'md' | 'lg'
  photo?: string | null
}) {
  const { url } = usePictureUrl(photo)
  const box = size === 'lg' ? 'size-14 text-lg' : 'size-11 text-sm'
  const style = `flex shrink-0 items-center justify-center rounded-full font-bold ${box} ${muted ? 'bg-line text-muted' : 'bg-brand-soft text-brand-dark'}`
  if (url) return <span aria-hidden className={`${box} shrink-0`}><RevealImage src={url} alt="" className={style} fallback={initials(name)} /></span>
  return <span aria-hidden className={style}>{initials(name)}</span>
}
