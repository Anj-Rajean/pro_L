import { useId } from 'react'
import type { CSSProperties, ReactNode } from 'react'

import { cn } from '@/lib/cn'

import {
  HOUSE,
  type HouseModel,
  type Material,
  type Opening,
  type Range,
  type Rail,
  type Volume,
} from '../data/house'

const SCALE = 34
type Point = readonly [x: number, y: number, z?: number]

/** Projection isométrique : x vers la droite, y vers la gauche, z vers le haut. */
const project = ([x, y, z = 0]: Point) =>
  [280 + (x - y) * 0.866 * SCALE, 250 + (x + y) * 0.5 * SCALE - z * SCALE] as const
const at = (point: Point) =>
  project(point)
    .map((n) => n.toFixed(1))
    .join(',')
const line = (...points: Point[]) => `M${points.map(at).join('L')}`
const face = (...points: Point[]) => `${line(...points)}Z`

/** Illustration : teintes fixes, identiques en clair et en sombre. Façade éclairée puis façade à l'ombre. */
const WALL: Record<Material, readonly [string, string]> = {
  blanc: ['#fbfaf8', '#dfdcd7'],
  anthracite: ['#4b5158', '#363b41'],
  bois: ['#c08a57', '#9a6b40'],
  brique: ['#c0694a', '#984f36'],
  beton: ['#c9cbcd', '#a5a8ac'],
}
/** Maçonnerie brute, avant les finitions. */
const RAW = ['#d8cfc3', '#bbb1a4', '#cbc2b6'] as const
const GLASS = ['#a9d8d4', '#7fb7b4'] as const
const FRAME = '#30353a'

type Side = 'left' | 'right'
/** Quadrilatère sur une façade avant : `along` suit x à gauche, y à droite. */
const onWall = ({ x, y }: Volume, side: Side, [a, b]: Range, [z0, z1]: Range) =>
  side === 'left'
    ? face([a, y[1], z0], [b, y[1], z0], [b, y[1], z1], [a, y[1], z1])
    : face([x[1], a, z0], [x[1], b, z0], [x[1], b, z1], [x[1], a, z1])

/** Traits réguliers : lames verticales du bois, rangs horizontaux de la brique. */
function texture({ x, y }: Volume, side: Side, material: Material, [a, b]: Range, [z0, z1]: Range) {
  const p = (along: number, z: number): Point => (side === 'left' ? [along, y[1], z] : [x[1], along, z])
  const steps = (from: number, to: number, gap: number) =>
    Array.from({ length: Math.max(0, Math.ceil((to - from) / gap) - 1) }, (_, i) => from + (i + 1) * gap)
  if (material === 'bois')
    return steps(a, b, 0.28)
      .map((u) => line(p(u, z0), p(u, z1)))
      .join('')
  if (material === 'brique')
    return steps(z0, z1, 0.3)
      .map((z) => line(p(a, z), p(b, z)))
      .join('')
  return ''
}

function Cladding(props: { volume: Volume; side: Side; material: Material; along: Range; z: Range }) {
  const { volume, side, material, along, z } = props
  const lines = texture(volume, side, material, along, z)
  return (
    <>
      <path d={onWall(volume, side, along, z)} fill={WALL[material][side === 'left' ? 0 : 1]} />
      {lines ? <path d={lines} stroke="#000" strokeOpacity={0.16} strokeWidth={1} /> : null}
    </>
  )
}

function OpeningShape({ volume, side, opening }: { volume: Volume; side: Side; opening: Opening }) {
  const [kind, along, z] = opening
  const shape = onWall(volume, side, along, z)
  if (kind === 'ombre') return <path d={shape} fill="#000" fillOpacity={0.22} />
  if (kind === 'porte') return <path d={shape} fill="#ffb800" stroke={FRAME} strokeWidth={1.5} />
  if (kind === 'garage') {
    const slats = [1, 2, 3].map((i) => z[0] + ((z[1] - z[0]) * i) / 4)
    const { x } = volume
    return (
      <>
        <path d={shape} fill="#8b9096" stroke={FRAME} strokeWidth={1.5} />
        <path d={slats.map((h) => line([x[1], along[0], h], [x[1], along[1], h])).join('')} stroke={FRAME} />
      </>
    )
  }
  if (kind !== 'verre') return <Cladding volume={volume} side={side} material={kind} along={along} z={z} />
  // Vitrage : un reflet en biais et des montants fins selon la largeur.
  const panes = Math.max(1, Math.round((along[1] - along[0]) / 1.1))
  const step = (along[1] - along[0]) / panes
  return (
    <>
      <path d={shape} fill={GLASS[side === 'left' ? 0 : 1]} />
      {Array.from({ length: panes }, (_, i) => (
        <path
          key={i}
          d={onWall(volume, side, [along[0] + i * step, along[0] + (i + 1) * step], z)}
          stroke={FRAME}
          strokeWidth={2}
        />
      ))}
    </>
  )
}

const box = (x: Range, y: Range, z: Range) => ({
  left: face([x[0], y[1], z[0]], [x[1], y[1], z[0]], [x[1], y[1], z[1]], [x[0], y[1], z[1]]),
  right: face([x[1], y[1], z[0]], [x[1], y[0], z[0]], [x[1], y[0], z[1]], [x[1], y[1], z[1]]),
  top: face([x[0], y[1], z[1]], [x[1], y[1], z[1]], [x[1], y[0], z[1]], [x[0], y[0], z[1]]),
})
const grow = ([a, b]: Range, by: number): Range => [a - by, b + by]
/** Hauteur gagnée par la toiture au-dessus des murs. */
const rise = ({ roof, y }: Volume) =>
  roof === 'tuiles' ? (y[1] - y[0]) * 0.42 : roof === 'tole' ? (y[1] - y[0]) * 0.24 + 0.2 : 0.3

function RoofShape({ volume, finished }: { volume: Volume; finished: boolean }) {
  const { x, y, z, roof, wall } = volume
  const top = z[1]
  const side = finished ? WALL[wall][1] : RAW[1]
  if (roof === 'dalle') {
    const edge = box(grow(x, 0.12), grow(y, 0.12), [top, top + 0.3])
    return (
      <>
        <path d={edge.left} fill="#f4f4f5" />
        <path d={edge.right} fill="#cfd0d3" />
        <path d={edge.top} fill="#fff" />
        <path d={box(grow(x, -0.12), grow(y, -0.12), [top, top + 0.3]).top} fill="#c3c6ca" />
        {volume.solar
          ? [0, 1, 2].map((i) => {
              const w = (x[1] - x[0] - 1) / 3
              const a = x[0] + 0.5 + i * w
              return (
                <path
                  key={i}
                  d={box([a, a + w - 0.15], grow(y, -0.6), [top, top + 0.4]).top}
                  fill="#24405c"
                  stroke="#8fb1cc"
                />
              )
            })
          : null}
      </>
    )
  }
  const o = 0.35
  const [x0, x1] = [x[0] - o, x[1] + o]
  if (roof === 'tole') {
    // Une seule pente, haute au fond.
    const high = top + (y[1] - y[0]) * 0.24
    const t = 0.2
    const slope = (high - top) / (y[1] - y[0])
    const [front, back] = [top - o * slope, high + o * slope]
    const rib = (u: number) => line([u, y[1] + o, front + t], [u, y[0] - o, back + t])
    return (
      <>
        <path d={face([x[1], y[1], top], [x[1], y[0], top], [x[1], y[0], high])} fill={side} />
        <path
          d={face(
            [x0, y[1] + o, front + t],
            [x1, y[1] + o, front + t],
            [x1, y[0] - o, back + t],
            [x0, y[0] - o, back + t],
          )}
          fill="#5a6670"
        />
        <path
          d={Array.from({ length: 11 }, (_, i) => rib(x0 + ((x1 - x0) * (i + 1)) / 12)).join('')}
          stroke="#45505a"
        />
        <path
          d={face(
            [x0, y[1] + o, front],
            [x1, y[1] + o, front],
            [x1, y[1] + o, front + t],
            [x0, y[1] + o, front + t],
          )}
          fill="#3f4850"
        />
        <path
          d={face(
            [x1, y[1] + o, front],
            [x1, y[0] - o, back],
            [x1, y[0] - o, back + t],
            [x1, y[1] + o, front + t],
          )}
          fill="#30383f"
        />
      </>
    )
  }
  // Deux pentes, rives fines.
  const mid = (y[0] + y[1]) / 2
  const ridge = top + (y[1] - y[0]) * 0.42
  const low = top - o * 0.84
  return (
    <>
      <path
        d={face([x0, y[0] - o, low], [x1, y[0] - o, low], [x1, mid, ridge], [x0, mid, ridge])}
        fill="#6b3a2c"
      />
      <path d={face([x[1], y[1], top], [x[1], y[0], top], [x[1], mid, ridge])} fill={side} />
      <path
        d={face([x0, y[1] + o, low], [x1, y[1] + o, low], [x1, mid, ridge], [x0, mid, ridge])}
        fill="#a5553c"
      />
      <path
        d={[1, 2, 3, 4, 5]
          .map((i) => {
            const k = i / 6
            const [v, h] = [y[1] + o + (mid - y[1] - o) * k, low + (ridge - low) * k]
            return line([x0, v, h], [x1, v, h])
          })
          .join('')}
        stroke="#8a4330"
      />
      <path
        d={line([x1, y[1] + o, low], [x1, mid, ridge], [x1, y[0] - o, low])}
        stroke="#4a2a21"
        strokeWidth={4}
      />
    </>
  )
}

function Part({ shown, children }: { shown: boolean; children: ReactNode }) {
  const style: CSSProperties = { opacity: shown ? 1 : 0, transform: shown ? 'none' : 'translateY(-18px)' }
  return (
    <g className="ease-out-soft transition-[opacity,transform] duration-500" style={style}>
      {children}
    </g>
  )
}

function VolumeShape({ volume, stage }: { volume: Volume; stage: number }) {
  const { x, y, z, wall } = volume
  const raw = box(x, y, z)
  const finished = stage >= HOUSE.finie
  return (
    <>
      <Part shown={stage >= HOUSE.murs}>
        <path d={raw.left} fill={RAW[0]} />
        <path d={raw.right} fill={RAW[1]} />
        <path d={raw.top} fill={RAW[2]} />
      </Part>
      <Part shown={finished}>
        <Cladding volume={volume} side="left" material={wall} along={x} z={z} />
        <Cladding volume={volume} side="right" material={wall} along={y} z={z} />
        {(['left', 'right'] as const).flatMap((side) =>
          (volume[side] ?? []).map((opening, i) => (
            <OpeningShape key={`${side}${i}`} volume={volume} side={side} opening={opening} />
          )),
        )}
      </Part>
      {volume.roof ? (
        <Part shown={stage >= HOUSE.toiture}>
          <RoofShape volume={volume} finished={finished} />
        </Part>
      ) : null}
    </>
  )
}

function RailShape({ rail, x, y, z }: Rail) {
  const { left, right } = box(x, y, [z, z + 0.8])
  return (
    <g fill="#bfe3dd" fillOpacity={0.45} stroke={FRAME} strokeWidth={1.2}>
      <path d={left} />
      {rail === 'deux' ? <path d={right} /> : null}
    </g>
  )
}

function Tree({ x, y, size }: { x: number; y: number; size: number }) {
  const [cx, cy] = project([x, y])
  return (
    <>
      <path d={`M${cx} ${cy}v${-size}`} stroke="#8a6a4f" strokeWidth={4} />
      <ellipse cx={cx} cy={cy - size * 1.5} rx={size * 0.62} ry={size * 0.85} fill="#096e61" />
      <ellipse cx={cx - size * 0.15} cy={cy - size * 1.65} rx={size * 0.36} ry={size * 0.55} fill="#2b9c8c" />
    </>
  )
}

const volumesOf = (model: HouseModel) => model.parts.filter((part): part is Volume => 'wall' in part)
/** Haut du dessin : le point arrière le plus élevé, sans descendre sous la marge habituelle. */
const topOf = (model: HouseModel) =>
  Math.min(
    0,
    ...volumesOf(model).map((v) => project([v.x[0] - 0.4, v.y[0] - 0.4, v.z[1] + rise(v) + 0.2])[1]),
  )

/** Maison isométrique qui se construit selon `stage`. Décorative : le texte voisin porte l'information. */
export function House({
  model,
  stage = HOUSE.finie,
  progress,
  className,
}: {
  model: HouseModel
  stage?: number
  progress?: number
  className?: string
}) {
  const id = useId()
  const minY = topOf(model)
  const site = box([-4.9, 4.9], [-4.1, 4.1], [-0.3, 0])
  const ground = volumesOf(model).filter((v) => v.z[0] < 1)
  const { pool, deck } = model
  const trees = model.trees ?? []
  // Un arbre au fond passe derrière la maison.
  const behind = (tree: { y: number }) => tree.y < 0
  const drawing = (
    <g>
      {' '}
      <path d={site.left} className="fill-separator-strong" />
      <path d={site.right} className="fill-separator-strong" />
      <path d={site.top} className="fill-surface-2 stroke-separator-strong" strokeWidth={1.5} />
      <Part shown={stage >= HOUSE.plan}>
        <g className="stroke-accent" strokeWidth={2.5}>
          {ground.map(({ x, y }) => (
            <path key={at([x[0], y[0]])} d={box(x, y, [0, 0]).top} />
          ))}
        </g>
      </Part>
      <Part shown={stage >= HOUSE.finie}>
        {deck ? <path d={box(deck.x, deck.y, [0, 0.02]).top} fill="#d9b48c" stroke="#b98d61" /> : null}
        {pool ? (
          <path d={box(pool.x, pool.y, [0, 0.02]).top} fill="#5cc3d6" stroke="#fff" strokeWidth={4} />
        ) : null}
        {trees.filter(behind).map((tree) => (
          <Tree key={tree.x} {...tree} />
        ))}
      </Part>
      <Part shown={stage >= HOUSE.fondations}>
        {ground.map(({ x, y }) => {
          const base = box(grow(x, 0.15), grow(y, 0.15), [0, 0.3])
          return (
            <g key={at([x[0], y[0]])}>
              <path d={base.left} fill="#a1a1aa" />
              <path d={base.right} fill="#71717a" />
              <path d={base.top} fill="#d4d4d8" />
            </g>
          )
        })}
      </Part>
      {model.parts.map((part, i) =>
        'wall' in part ? (
          <VolumeShape key={i} volume={part} stage={stage} />
        ) : (
          <Part key={i} shown={stage >= HOUSE.finie}>
            <RailShape {...part} />
          </Part>
        ),
      )}
      <Part shown={stage >= HOUSE.finie}>
        {trees
          .filter((tree) => !behind(tree))
          .map((tree) => (
            <Tree key={tree.x} {...tree} />
          ))}
      </Part>
    </g>
  )
  return (
    <svg
      viewBox={`0 ${minY} 560 ${430 - minY}`}
      preserveAspectRatio="xMidYMax meet"
      aria-hidden="true"
      data-stage={stage}
      data-floors={model.levels}
      data-model={model.name}
      data-volumes={volumesOf(model).length}
      className={cn('w-full', className)}
      fill="none"
      strokeLinejoin="round"
    >
      {progress === undefined ? (
        drawing
      ) : (
        <>
          <defs>
            <g id={id}>{drawing}</g>
            <clipPath id={id + '-reveal'}>
              <rect y={430 - ((430 - minY) * progress) / 100} width={560} height={430 - minY} />
            </clipPath>
          </defs>
          <use href={'#' + id} opacity=".28" style={{ filter: 'grayscale(1)' }} />
          <use href={'#' + id} data-progress={progress} clipPath={'url(#' + id + '-reveal)'} />
        </>
      )}
    </svg>
  )
}

/** Contours d'un modèle à toits plats, dessinés progressivement. Le fond (`className` fill-…) cache l'arrière. */
/** Maison au trait ; le toit prend le jaune du casque, comme sur le logo. */
export function HouseOutline({ model, className }: { model: HouseModel; className?: string }) {
  const paths = volumesOf(model).flatMap((volume) => {
    const { x, y, z } = volume
    const walls = box(x, y, z)
    const roof = box(grow(x, 0.12), grow(y, 0.12), [z[1], z[1] + 0.3])
    return [
      walls.left,
      walls.right,
      ...(['left', 'right'] as const).flatMap((side) =>
        (volume[side] ?? []).map(([, along, height]) => onWall(volume, side, along, height)),
      ),
    ]
      .map((d) => ({ d, roof: false }))
      .concat([roof.left, roof.right, roof.top].map((d) => ({ d, roof: true })))
  })
  const minY = topOf(model)
  return (
    <svg
      viewBox={`60 ${minY} 440 ${390 - minY}`}
      aria-hidden="true"
      className={cn('w-full', className)}
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinejoin="round"
    >
      {paths.map(({ d, roof }, i) => (
        <path
          key={i}
          d={d}
          pathLength={1}
          className={cn('a-draw', roof && 'stroke-helmet')}
          style={{ '--i': i * 0.5 } as CSSProperties}
        />
      ))}
    </svg>
  )
}
