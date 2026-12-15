import type { ReactNode } from 'react'

/** A number inside a ring that fills up to `share` (0–1); without a share only the number. */
export function Ring({ share, done, children }: { share: number | null; done?: boolean; children: ReactNode }) {
  const r = 26
  const length = 2 * Math.PI * r
  const filled = share === null ? 0 : Math.max(0, Math.min(1, share))
  return (
    <span className="relative grid size-20 place-items-center">
      <svg viewBox="0 0 64 64" className="absolute inset-0 size-full -rotate-90" aria-hidden>
        <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" className="stroke-line" />
        {filled > 0 && (
          <circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" strokeLinecap="round"
            className={`${done ? 'stroke-emerald-500' : 'stroke-accent'} motion-safe:transition-[stroke-dashoffset] motion-safe:duration-700`}
            strokeDasharray={length} strokeDashoffset={length * (1 - filled)} />
        )}
      </svg>
      <span className="relative text-center leading-none">{children}</span>
    </span>
  )
}
