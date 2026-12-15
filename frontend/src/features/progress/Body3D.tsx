import { useEffect, useRef, useState } from 'react'
import {
  ACESFilmicToneMapping, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, DirectionalLight, Group,
  HemisphereLight, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Scene, SRGBColorSpace, WebGLRenderer,
} from 'three'

import type { BodyInput } from './bodyModel'
import { loadBodyMesh, shapedPositions, sliders, type BodyMesh } from './body3dModel'

export interface Figure { body: BodyInput; tone: 'now' | 'then' }

const CLAY = { light: { now: '#cfc9bf', then: '#f07a45' }, dark: { now: '#d9d4cc', then: '#ff8452' } }

function softShadow(): CanvasTexture {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const grad = g.createRadialGradient(64, 64, 4, 64, 64, 62)
  grad.addColorStop(0, 'rgba(0,0,0,0.32)')
  grad.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 128, 128)
  return new CanvasTexture(c)
}

/**
 * One or two 3D bodies side by side, in soft studio light. Drag to turn them. Renders only on
 * change (no animation loop), and gives everything back to the GPU when it leaves the screen.
 */
export default function Body3D({ figures, className = '', onFailed }: { figures: Figure[]; className?: string; onFailed?: () => void }) {
  const host = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  const key = figures.map((f) => `${f.tone}:${f.body.sex}:${f.body.heightCm}:${f.body.weightKg.toFixed(2)}:${f.body.fatKg ?? ''}:${f.body.waistCm ?? ''}:${f.body.neckCm ?? ''}:${f.body.hipsCm ?? ''}`).join('|')

  useEffect(() => {
    const el = host.current
    if (!el) return
    let disposed = false
    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
    } catch {
      onFailed?.()
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.outputColorSpace = SRGBColorSpace
    renderer.toneMapping = ACESFilmicToneMapping
    renderer.domElement.style.touchAction = 'pan-y'
    renderer.domElement.style.display = 'block'
    el.appendChild(renderer.domElement)

    const dark = document.documentElement.dataset.pomakMode === 'dark'
    const scene = new Scene()
    scene.add(new HemisphereLight(0xffffff, dark ? 0x3a3631 : 0xb9b2a6, dark ? 1.4 : 1.2))
    const key1 = new DirectionalLight(0xffffff, 2.4); key1.position.set(3, 6, 6); scene.add(key1)
    const rim = new DirectionalLight(0xffffff, 1.3); rim.position.set(-4, 4, -5); scene.add(rim)
    const fill = new DirectionalLight(0xffe9d6, 0.5); fill.position.set(-5, 1, 4); scene.add(fill)
    const camera = new PerspectiveCamera(26, 1, 0.1, 200)
    const turn = new Group()
    scene.add(turn)
    const shadowTexture = softShadow()
    const toDispose: { dispose: () => void }[] = [shadowTexture]
    let yaw = -0.45

    // What the camera must keep in view: set once the bodies are built, refitted on every resize.
    let bounds: { width: number; height: number } | null = null
    const render = () => { if (!disposed) renderer.render(scene, camera) }
    const fit = () => {
      if (!bounds) return
      const vfov = (camera.fov * Math.PI) / 180
      const tan = Math.tan(vfov / 2)
      // The full height (with a little room) and the full width, whichever needs more distance.
      const distance = Math.max((bounds.height * 1.12) / (2 * tan), (bounds.width * 1.08) / (2 * tan * camera.aspect))
      camera.position.set(0, bounds.height * 0.5, distance)
      camera.lookAt(0, bounds.height * 0.49, 0)
    }
    const resize = () => {
      const w = el.clientWidth || 300
      const h = el.clientHeight || 320
      renderer.setSize(w, h, false)
      renderer.domElement.style.width = `${w}px`
      renderer.domElement.style.height = `${h}px`
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      fit()
      render()
    }

    void (async () => {
      try {
        const meshes: { mesh: BodyMesh; figure: Figure }[] = []
        for (const figure of figures) meshes.push({ mesh: await loadBodyMesh(figure.body.sex), figure })
        if (disposed) return
        const heightUnits = 17
        // The model stands with arms out: space the bodies by their real width so hands never overlap.
        const shaped = meshes.map(({ mesh, figure }) => {
          const positions = shapedPositions(mesh, sliders(figure.body))
          const scale = (figure.body.heightCm / 10) / mesh.height * (heightUnits / 17.5)
          let half = 0
          let top = -Infinity
          for (let i = 0; i < positions.length; i += 3) {
            half = Math.max(half, Math.abs(positions[i]))
            top = Math.max(top, positions[i + 1])
          }
          return { positions, scale, half: half * scale, tall: (top - mesh.minY) * scale }
        })
        const half = Math.max(...shaped.map((x) => x.half))
        const spacing = 2 * half * Math.abs(Math.cos(yaw)) + 1.2
        meshes.forEach(({ mesh, figure }, i) => {
          const geometry = new BufferGeometry()
          const { positions } = shaped[i]
          geometry.setAttribute('position', new BufferAttribute(positions, 3))
          geometry.setIndex(new BufferAttribute(mesh.indices, 1))
          geometry.computeVertexNormals()
          const material = new MeshStandardMaterial({ color: new Color(CLAY[dark ? 'dark' : 'light'][figure.tone]), roughness: 0.62, metalness: 0 })
          const body = new Mesh(geometry, material)
          // Feet on the floor, real height (the model is in decimetres), centred per slot.
          const scale = (figure.body.heightCm / 10) / mesh.height * (heightUnits / 17.5)
          body.scale.setScalar(scale)
          body.position.y = -mesh.minY * scale
          const slot = new Group()
          slot.position.x = (i - (meshes.length - 1) / 2) * spacing
          slot.add(body)
          const shadow = new Mesh(new CircleGeometry(2.1, 40), new MeshBasicMaterial({ map: shadowTexture, transparent: true, depthWrite: false }))
          shadow.rotation.x = -Math.PI / 2
          shadow.position.y = 0.01
          slot.add(shadow)
          turn.add(slot)
          toDispose.push(geometry, material, shadow.geometry, shadow.material as MeshBasicMaterial)
        })
        // The real extent of the shaped, scaled bodies (a tall person is taller than the reference).
        bounds = { width: (meshes.length - 1) * spacing + 2 * half, height: Math.max(...shaped.map((x) => x.tall)) }
        turn.children.forEach((slot) => { slot.rotation.y = yaw })
        resize()
        setReady(true)
      } catch {
        if (!disposed) onFailed?.()
      }
    })()

    // Drag to turn (both bodies together); vertical swipes keep scrolling the page.
    let dragging: number | null = null
    const down = (e: PointerEvent) => { dragging = e.clientX; renderer.domElement.setPointerCapture(e.pointerId) }
    const move = (e: PointerEvent) => {
      if (dragging === null) return
      yaw += (e.clientX - dragging) * 0.012
      dragging = e.clientX
      turn.children.forEach((slot) => { slot.rotation.y = yaw })
      render()
    }
    const up = () => { dragging = null }
    renderer.domElement.addEventListener('pointerdown', down)
    renderer.domElement.addEventListener('pointermove', move)
    renderer.domElement.addEventListener('pointerup', up)
    renderer.domElement.addEventListener('pointercancel', up)
    const observer = new ResizeObserver(resize)
    observer.observe(el)

    return () => {
      disposed = true
      observer.disconnect()
      toDispose.forEach((d) => d.dispose())
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    }
    // The figures are compared by `key`; the callback is stable enough for this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return (
    <div ref={host} className={`relative ${className}`} aria-hidden>
      {!ready && <div className="absolute inset-0 animate-pulse rounded-2xl bg-surface motion-reduce:animate-none" />}
    </div>
  )
}
