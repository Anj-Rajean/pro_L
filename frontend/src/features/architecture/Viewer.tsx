import { useEffect, useRef, useState } from 'react'
import { Download, Maximize, Minus, Moon, Move, Plus, RotateCcw, Ruler } from 'lucide-react'
import { HouseIllustration, specOf } from '@/components/house-illustration'
import { onReducedMotion, prefersReducedMotion } from '@/lib/motion'
import type { Design } from './models'
import type { createRenderer } from './renderer'

const views: Record<string, [number, number]> = {
  Perspective: [0.56, 0.38],
  Face: [0, 0.04],
  Arrière: [Math.PI, 0.04],
  Côté: [Math.PI / 2, 0.04],
  Aérienne: [0, 1.56],
  Orthographique: [0.75, 0.6],
}
export function Viewer({ design }: { design: Design }) {
  const canvas = useRef<HTMLCanvasElement>(null),
    renderer = useRef<ReturnType<typeof createRenderer>>(null)
  const [flat, setFlat] = useState(false),
    [failed, fail] = useState(false),
    [ready, start] = useState(false)
  const [mode, setMode] = useState({ night: false, tech: false, pan: false })
  const [view, select] = useState('Perspective')
  const [full, expand] = useState(false)
  const container = useRef<HTMLDivElement>(null)
  const animation = useRef<((finish: boolean) => void) | null>(null)
  const drag = useRef<[number, number] | null>(null)
  useEffect(() => {
    const element = canvas.current
    if (!element || typeof window.WebGL2RenderingContext === 'undefined') return
    let active = true
    const lost = () => {
      animation.current?.(false)
      fail(true)
    }
    element.addEventListener('webglcontextlost', lost)
    import('./renderer')
      .then(({ createRenderer }) => {
        if (!active) return
        renderer.current = createRenderer(element)
        if (renderer.current) start(true)
        else fail(true)
      })
      .catch(() => {
        if (active) fail(true)
      })
    const unsubscribe = onReducedMotion(() => animation.current?.(true))
    return () => {
      unsubscribe?.()
      animation.current?.(false)
      element.removeEventListener('webglcontextlost', lost)
      active = false
      renderer.current?.dispose()
      renderer.current = null
    }
  }, [])
  useEffect(() => {
    if (ready && !flat && !failed) renderer.current?.update(design)
  }, [ready, design, flat, failed])
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') expand(false)
    }
    const sync = () => expand(document.fullscreenElement === container.current)
    document.addEventListener('fullscreenchange', sync)
    window.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('fullscreenchange', sync)
      window.removeEventListener('keydown', close)
    }
  }, [])
  const fallback = flat || failed || typeof window.WebGL2RenderingContext === 'undefined'
  function go(name: string) {
    const r = renderer.current
    if (!r) return
    const target = views[name]
    if (!target) return
    const [yaw, pitch] = target
    animation.current?.(false)
    const c = r.camera,
      source = { ...c }
    const delta = Math.atan2(Math.sin(yaw - c.yaw), Math.cos(yaw - c.yaw))
    const started = performance.now()
    const projection = name === 'Orthographique' ? 0 : 1
    let frame = 0
    function tick(time: number) {
      const remaining = Math.max(0, 1 - Math.max(0, time - started) / 280) ** 3
      Object.assign(c, {
        yaw: source.yaw + delta * (1 - remaining),
        pitch: pitch + (source.pitch - pitch) * remaining,
        x: source.x * remaining,
        y: source.y * remaining,
        zoom: 1 + (source.zoom - 1) * remaining,
        perspective: projection + (source.perspective - projection) * remaining,
      })
      renderer.current?.drawNow()
      if (remaining) frame = requestAnimationFrame(tick)
      else animation.current = null
    }
    select(name)
    animation.current = (finish) => {
      cancelAnimationFrame(frame)
      animation.current = null
      if (finish) tick(started + 280)
    }
    if (prefersReducedMotion()) tick(started + 280)
    else frame = requestAnimationFrame(tick)
  }
  function zoom(factor: number) {
    if (animation.current) {
      animation.current(false)
      select('Libre')
    }
    const r = renderer.current
    if (r) {
      r.camera.zoom = Math.min(3, Math.max(0.5, r.camera.zoom * factor))
      r.draw()
    }
  }
  function toggle(key: keyof typeof mode) {
    const r = renderer.current
    if (!r) return
    setMode({ ...mode, [key]: !mode[key] })
    if (key !== 'pan') {
      r.camera[key] = !mode[key]
      r.draw()
    }
  }
  function download() {
    if (canvas.current) {
      animation.current?.(true)
      renderer.current?.drawNow()
      const a = document.createElement('a')
      a.download = design.plan.name + '.png'
      a.href = canvas.current.toDataURL()
      a.click()
    }
  }
  return (
    <div
      className={full ? 'studio-view bg-surface fixed inset-0 z-[100] p-4' : 'studio-view'}
      ref={container}
      data-testid="apercu-maison"
    >
      <canvas
        ref={canvas}
        hidden={fallback}
        aria-label={'Perspective interactive de ' + design.plan.name}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = [e.clientX, e.clientY]
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onPointerMove={(e) => {
          const r = renderer.current
          if (!drag.current || !r) return
          animation.current?.(false)
          select('Libre')
          const dx = e.clientX - drag.current[0],
            dy = e.clientY - drag.current[1]
          drag.current = [e.clientX, e.clientY]
          const c = r.camera
          if (mode.pan || e.shiftKey) {
            c.x += (2 * dx) / e.currentTarget.clientWidth
            c.y -= (2 * dy) / e.currentTarget.clientHeight
          } else {
            c.yaw -= dx * 0.012
            c.pitch = Math.max(0.02, Math.min(1.56, c.pitch + dy * 0.009))
          }
          r.draw()
        }}
      />
      {fallback ? (
        <HouseIllustration
          {...specOf({ ...design.form, land_area: design.land || null })}
          size="large"
          note
          className="h-72"
        />
      ) : !ready ? (
        <p role="status">Chargement de la perspective…</p>
      ) : null}
      <div className="view-tools">
        {!fallback && (
          <>
            <select aria-label="Angle de vue" value={view} onChange={(e) => go(e.target.value)}>
              {view === 'Libre' && <option>Libre</option>}
              {Object.keys(views).map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            {(
              [
                ['Réinitialiser', RotateCcw, 'reset'],
                ['Agrandir', Plus, 'in'],
                ['Réduire', Minus, 'out'],
                ['Déplacer', Move, 'pan', mode.pan],
                ['Nuit', Moon, 'night', mode.night],
                ['Technique', Ruler, 'tech', mode.tech],
                ['Exporter en PNG', Download, 'export'],
              ] as const
            ).map(([title, Icon, action, pressed]) => (
              <button
                key={title}
                type="button"
                title={title}
                aria-label={title}
                aria-pressed={pressed}
                onClick={() => {
                  if (action === 'reset') go('Perspective')
                  else if (action === 'in') zoom(1.18)
                  else if (action === 'out') zoom(0.85)
                  else if (action === 'export') download()
                  else toggle(action)
                }}
              >
                <Icon size={17} />
              </button>
            ))}
          </>
        )}
        <button
          type="button"
          aria-label="Plein écran"
          aria-pressed={full}
          onClick={() => {
            if (document.fullscreenElement) {
              void document.exitFullscreen()
              return
            }
            if (!full && document.fullscreenEnabled && container.current) {
              void container.current.requestFullscreen().catch(() => expand(true))
              return
            }
            expand(!full)
          }}
        >
          <Maximize size={17} />
        </button>
        {ready && !failed && (
          <button
            type="button"
            onClick={() => {
              animation.current?.(true)
              setFlat(!flat)
            }}
          >
            {flat ? '3D' : '2D'}
          </button>
        )}
      </div>
      <p className="text-footnote text-label-2">
        {fallback ? 'Schéma générique 2D.' : 'Faites glisser pour tourner. Maj + glisser pour déplacer.'}{' '}
        Concept à valider par un ingénieur.
      </p>
    </div>
  )
}
