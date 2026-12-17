import { useId } from 'react'

/* Small, decorative data shapes. The numbers they show are always written next to them as text. */

/** A short trend line with a soft fill and a dot on the latest value. */
export function Sparkline({ values, width = 96, height = 32, className = '' }: { values: number[]; width?: number; height?: number; className?: string }) {
  const id = useId()
  if (values.length < 2) return null
  const min = Math.min(...values)
  const max = Math.max(...values)
  const pad = 4
  const points = values.map((v, i) => [
    pad + (i / (values.length - 1)) * (width - pad * 2),
    pad + (1 - (v - min) / (max - min || 1)) * (height - pad * 2),
  ])
  const line = points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const [lx, ly] = points[points.length - 1]
  return (
    // Fills the width it is given up to `width`; the height follows the aspect ratio, so it never overflows a narrow tile.
    <svg viewBox={`0 0 ${width} ${height}`} className={`block h-auto w-full overflow-visible text-accent ${className}`} style={{ maxWidth: '100%', width }} aria-hidden>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="currentColor" stopOpacity=".25" />
          <stop offset="1" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${line} L${lx} ${height} L${points[0][0]} ${height} Z`} fill={`url(#${id})`} />
      <path d={line} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={lx} cy={ly} r="3.5" fill="currentColor" stroke="var(--color-card)" strokeWidth="2" />
    </svg>
  )
}

/**
 * A macro against its goal. `row` puts the label and value on one line above a longer bar.
 * `incomplete` (e.g. "1 unknown") marks a subtotal that leaves out foods without this value: the
 * number gets a "+" and the note, and no progress bar is drawn, so a partial sum never reads as reached.
 */
export function MacroBar({ label, value, target, color, row = false, incomplete }: { label: string; value: number; target: number | null; color: string; row?: boolean; incomplete?: string | null }) {
  const pct = target ? Math.min(100, (value / target) * 100) : 0
  const amount = (
    <span className={`${row ? 'shrink-0 text-xs' : 'mt-0.5 block text-sm'} font-semibold tabular-nums`}>
      {Math.round(value)}{incomplete ? '+' : ''}
      {target ? <span className="font-normal text-muted">/{Math.round(target)} g</span> : ' g'}
    </span>
  )
  return (
    <div className="min-w-0">
      <div className={row ? 'flex items-baseline justify-between gap-2' : ''}>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <span className="size-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden />
          <span className="truncate">{label}</span>
        </span>
        {amount}
      </div>
      {incomplete ? (
        <p className="mt-0.5 text-[11px] text-muted">{incomplete}</p>
      ) : target ? (
        <div className={`${row ? 'mt-1 h-2' : 'mt-1 h-1.5'} overflow-hidden rounded-full bg-brand-soft`} aria-hidden>
          <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${pct}%`, background: color }} />
        </div>
      ) : null}
    </div>
  )
}

/** A row of equal segments, one per item, filled when done. */
export function Segments({ done, total, className = '' }: { done: number; total: number; className?: string }) {
  return (
    <div className={`flex gap-1.5 ${className}`} aria-hidden>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-1.5 flex-1 rounded-full ${i < done ? 'bg-accent' : 'bg-brand-soft'}`} />
      ))}
    </div>
  )
}

/** 270° arc gauge. `label` is the accessible text for the value it shows. */
export function Arc({ value, max, size = 76, stroke = 8, label, children }: { value: number; max: number; size?: number; stroke?: number; label: string; children?: React.ReactNode }) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  return (
    <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="rotate-[135deg]" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-brand-soft)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * 0.75} ${c}`} />
        {pct > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-accent)" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${c * 0.75 * pct} ${c}`} style={{ transition: 'stroke-dasharray .5s ease' }} />}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  )
}
