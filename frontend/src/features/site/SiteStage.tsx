import { useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'

/**
 * A fixed-size composition of app pieces, scaled down as a whole to fit narrow screens so the
 * arrangement never reflows. With a mouse, its layers drift a little with the pointer (deeper
 * layers further), which gives the scene depth without any motion of its own.
 */
export function Stage({ width, height, children, className = '' }: { width: number; height: number; children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  // Until measured (and in the prerendered page) CSS sizes the stage: its height from the aspect
  // ratio and, where the browser can divide lengths, its scale too. Nothing moves once React measures.
  const [scale, setScale] = useState<number | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, entry.contentRect.width / width)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [width])

  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerType !== 'mouse') return
    const box = event.currentTarget.getBoundingClientRect()
    event.currentTarget.style.setProperty('--px', (((event.clientX - box.left) / box.width) * 2 - 1).toFixed(3))
    event.currentTarget.style.setProperty('--py', (((event.clientY - box.top) / box.height) * 2 - 1).toFixed(3))
  }
  const leave = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.style.setProperty('--px', '0')
    event.currentTarget.style.setProperty('--py', '0')
  }

  return (
    <div ref={ref} className={`site-stage ${className}`} style={{ aspectRatio: `${width} / ${height}`, maxHeight: height, '--stage-w': `${width}px` } as CSSProperties}
      onPointerMove={move} onPointerLeave={leave} aria-hidden>
      <div className="site-stage-inner" style={{ width, height, transform: scale === null ? undefined : `scale(${scale})` }}>{children}</div>
    </div>
  )
}

/**
 * One piece of a stage, placed in stage pixels; `depth` sets how far it drifts with the pointer and
 * `tilt` turns it a few degrees, so loose cards read as laid down by hand.
 */
export function Layer({ x, y, width, depth = 10, delay = 0, tilt = 0, children }: { x: number; y: number; width?: number; depth?: number; delay?: number; tilt?: number; children: ReactNode }) {
  return (
    <div className="site-layer" style={{ left: x, top: y, width, animationDelay: `${delay}ms`, '--depth': depth } as CSSProperties}>
      <div className="site-layer-drift"><div style={tilt ? { transform: `rotate(${tilt}deg)` } : undefined}>{children}</div></div>
    </div>
  )
}
