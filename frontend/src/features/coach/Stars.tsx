import { useTranslation } from 'react-i18next'

const STAR = 'M12 2.8l2.83 5.73 6.32.92-4.57 4.46 1.08 6.3L12 17.24l-5.66 2.97 1.08-6.3L2.85 9.45l6.32-.92z'

/** Read-only stars, filled to the average (rounded to a half). */
export function Stars({ value, size = 16 }: { value: number; size?: number }) {
  const { t } = useTranslation()
  const half = Math.round(value * 2) / 2
  return (
    <span role="img" aria-label={t('coachSpace.reviews.starsLabel', { value })} className="inline-flex items-center">
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = half >= n ? 1 : half >= n - 0.5 ? 0.5 : 0
        return (
          <svg key={n} aria-hidden width={size} height={size} viewBox="0 0 24 24">
            <defs><linearGradient id={`star-${n}-${fill}`}><stop offset={`${fill * 100}%`} stopColor="var(--color-accent, #ff5a1f)" /><stop offset={`${fill * 100}%`} stopColor="transparent" /></linearGradient></defs>
            <path d={STAR} fill={`url(#star-${n}-${fill})`} stroke="var(--color-accent, #ff5a1f)" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
        )
      })}
    </span>
  )
}

/** Five tappable stars (44px targets) for writing a review. */
export function StarPicker({ value, onChange, disabled = false }: { value: number; onChange: (value: number) => void; disabled?: boolean }) {
  const { t } = useTranslation()
  return (
    <div role="radiogroup" aria-label={t('coachSpace.reviews.yourRating')} className="flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={t('coachSpace.reviews.starsLabel', { value: n })}
          disabled={disabled} onClick={() => onChange(n)} className="grid size-11 place-items-center disabled:opacity-50">
          <svg aria-hidden width="30" height="30" viewBox="0 0 24 24">
            <path d={STAR} fill={n <= value ? 'var(--color-accent, #ff5a1f)' : 'transparent'} stroke="var(--color-accent, #ff5a1f)" strokeWidth="1.5" strokeLinejoin="round" />
          </svg>
        </button>
      ))}
    </div>
  )
}
