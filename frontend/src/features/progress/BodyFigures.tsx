import { Component, lazy, Suspense, useState, type ReactNode } from 'react'

import { Silhouette } from './Silhouette'
import type { Figure } from './Body3D'

const Body3D = lazy(() => import('./Body3D'))

/** A failed lazy import (e.g. an old app asking for a chunk a newer deploy removed) shows the flat outline. */
class FallbackOnError extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  componentDidCatch() { this.props.onError() }
  render() { return this.state.failed ? null : this.props.children }
}

let webgl: boolean | null = null
function webglAvailable(): boolean {
  if (webgl === null) {
    try {
      const canvas = document.createElement('canvas')
      webgl = !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'))
    } catch {
      webgl = false
    }
  }
  return webgl
}

/**
 * One or two bodies with captions under them: a 3D model that turns with a finger where the
 * phone has WebGL (loaded only here), otherwise the flat outline.
 */
export function BodyFigures({ figures, captions, height = 'h-72' }: { figures: Figure[]; captions: ReactNode[]; height?: string }) {
  const [failed, setFailed] = useState(false)
  const cols = figures.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
  const flat = (
    <div className={`grid ${cols} gap-3`}>
      {figures.map((f, i) => (
        <div key={i} className="flex justify-center">
          <Silhouette body={f.body} tone={f.tone} compare={f.tone === 'then' ? figures.find((x) => x.tone === 'now')?.body : undefined} className={`${height} w-auto`} />
        </div>
      ))}
    </div>
  )
  return (
    <div>
      {!failed && webglAvailable() ? (
        <FallbackOnError onError={() => setFailed(true)}>
          <Suspense fallback={<div aria-hidden className={`${height} w-full animate-pulse rounded-2xl bg-surface motion-reduce:animate-none`} />}>
            <Body3D figures={figures} className={`${height} w-full`} onFailed={() => setFailed(true)} />
          </Suspense>
        </FallbackOnError>
      ) : flat}
      <div className={`mt-1 grid ${cols} gap-3`}>
        {captions.map((c, i) => <div key={i} className="text-center text-sm">{c}</div>)}
      </div>
    </div>
  )
}
