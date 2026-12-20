import { useTranslation } from 'react-i18next'

/** The visible way to a workout's options; pressing and holding the workout is the shortcut. */
export function MoreButton({ name, onClick, disabled = false, compact = false }: { name: string; onClick: () => void; disabled?: boolean; compact?: boolean }) {
  const { t } = useTranslation()
  const label = t('workoutOptions.more', { name })
  return (
    <button type="button" disabled={disabled} onClick={onClick} aria-haspopup="dialog" aria-label={label} title={label}
      className={`grid ${compact ? 'h-11 w-full' : 'size-11 shrink-0'} place-items-center rounded-full text-muted hover:bg-brand-soft active:bg-line disabled:opacity-50`}>
      <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
    </button>
  )
}
