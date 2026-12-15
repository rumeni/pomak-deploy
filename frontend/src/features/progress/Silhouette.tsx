import { useMemo } from 'react'

import { bodyShape, outline, VIEW_HEIGHT, VIEW_WIDTH, type BodyInput } from './bodyModel'

/**
 * An approximate front outline: decorative for screen readers (the numbers say what matters).
 * `compare`: another body drawn as a thin outline behind, so a small change is still visible.
 */
export function Silhouette({ body, tone = 'now', compare, className = '' }: { body: BodyInput; tone?: 'now' | 'then'; compare?: BodyInput; className?: string }) {
  const shape = useMemo(() => outline(bodyShape(body)), [body])
  const other = useMemo(() => (compare ? outline(bodyShape(compare)) : null), [compare])
  // Opaque fills: overlapping arms and body must not draw darker seams.
  const fill = tone === 'now' ? 'fill-ink' : 'fill-accent'
  return (
    <svg viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`} aria-hidden className={className}>
      <g className={fill}>
        <path d={shape.arms[0]} />
        <path d={shape.arms[1]} />
        <path d={shape.body} />
        <circle cx={shape.head.cx} cy={shape.head.cy} r={shape.head.r} />
      </g>
      {other && (
        <g className="fill-none stroke-muted" strokeWidth={0.7} strokeDasharray="2 1.5">
          <path d={other.arms[0]} />
          <path d={other.arms[1]} />
          <path d={other.body} />
        </g>
      )}
    </svg>
  )
}
