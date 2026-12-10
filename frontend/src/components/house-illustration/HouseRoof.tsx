import { useId } from 'react'

import { ROOF_COLORS } from './finishingPresets'
import { boxFaces, grow, pathOf, roofRise, steps } from './illustrationUtils'
import type { Box, Frame, Point, RoofShape, RoofType, Skin } from './types'

const OVERHANG = 0.22
type Quad = [Point, Point, Point, Point]

/** Pan de toiture avec son motif (ondes de tôle ou rangs de tuiles), limité au pan par un masque. */
function Slope({
  frame,
  points,
  fill,
  pattern,
}: {
  frame: Frame
  points: Point[]
  fill: string
  pattern: string
}) {
  const id = `toit${useId().replace(/[^a-zA-Z0-9]/g, '')}`
  const d = pathOf(frame, points)
  return (
    <>
      <path d={d} fill={fill} />
      {pattern ? (
        <>
          <clipPath id={id}>
            <path d={d} />
          </clipPath>
          <path d={pattern} clipPath={`url(#${id})`} stroke="#000" strokeOpacity={0.16} strokeWidth={0.8} />
        </>
      ) : null}
    </>
  )
}

/** Toiture posée sur le dernier niveau ; elle suit l'emprise de la maison. */
export function HouseRoof({
  frame,
  house,
  shape,
  material,
  wall,
  luxury,
}: {
  frame: Frame
  house: Box
  shape: RoofShape
  material: RoofType
  wall: Skin
  luxury: boolean
}) {
  const { x, y } = house
  const top = house.z[1]
  const colors = ROOF_COLORS[material]
  const rise = roofRise(shape, house)
  const line = (p: Point, q: Point) => pathOf(frame, [p, q], false)

  if (shape === 'flat' || shape === 'terrace') {
    const terrace = shape === 'terrace'
    const height = terrace ? 0.3 : 0.14
    const edge = boxFaces({
      x: grow(x, terrace ? 0.04 : 0.12),
      y: grow(y, terrace ? 0.04 : 0.12),
      z: [top, top + height],
    })
    // Haut standing : rive anthracite fine ; sinon la rive prend la teinte des murs ou du béton.
    const sides = luxury
      ? (['#454b52', '#363b41'] as const)
      : terrace
        ? wall.fill
        : ([colors.dark, colors.edge] as const)
    return (
      <g data-part="toiture" data-roof={shape}>
        <path d={pathOf(frame, edge.left)} fill={sides[0]} />
        <path d={pathOf(frame, edge.right)} fill={sides[1]} />
        <path d={pathOf(frame, edge.top)} fill={terrace ? sides[0] : colors.slope} />
        {terrace ? (
          <path
            d={pathOf(frame, boxFaces({ x: grow(x, -0.1), y: grow(y, -0.1), z: [top, top + height] }).top)}
            fill={colors.dark}
          />
        ) : null}
      </g>
    )
  }

  const o = OVERHANG
  const [x0, x1] = [x[0] - o, x[1] + o]
  const [y0, y1] = [y[0] - o, y[1] + o]
  const mid = (y[0] + y[1]) / 2
  const metal = material === 'tole'

  if (shape === 'shed') {
    // Une seule pente, haute au fond.
    const slope = rise / (y[1] - y[0])
    const [front, back] = [top - o * slope, top + rise + o * slope]
    const plane: Point[] = [
      [x0, y1, front],
      [x1, y1, front],
      [x1, y0, back],
      [x0, y0, back],
    ]
    const pattern = metal
      ? steps(x0, x1, 0.14)
          .map((u) => line([u, y1, front], [u, y0, back]))
          .join('')
      : steps(0, 1, 0.12)
          .map((k) =>
            line(
              [x0, y1 - (y1 - y0) * k, front + (back - front) * k],
              [x1, y1 - (y1 - y0) * k, front + (back - front) * k],
            ),
          )
          .join('')
    return (
      <g data-part="toiture" data-roof={shape}>
        <path
          d={pathOf(frame, [
            [x[1], y[1], top],
            [x[1], y[0], top],
            [x[1], y[0], top + rise],
          ])}
          fill={wall.fill[1]}
        />
        <Slope frame={frame} points={plane} fill={colors.slope} pattern={pattern} />
        <path
          d={pathOf(frame, [
            [x1, y1, front],
            [x1, y0, back],
            [x1, y0, back - 0.08],
            [x1, y1, front - 0.08],
          ])}
          fill={colors.edge}
        />
        <path
          d={pathOf(frame, [
            [x0, y1, front],
            [x1, y1, front],
            [x1, y1, front - 0.08],
            [x0, y1, front - 0.08],
          ])}
          fill={colors.edge}
        />
      </g>
    )
  }

  const ridge = top + rise
  const low = top - o * (rise / ((y[1] - y[0]) / 2))
  // Croupe : arêtiers à 45° en plan ; une maison étroite devient une pyramide.
  const half = (y[1] - y[0]) / 2
  const hip = shape === 'hip'
  const ra = hip ? Math.min(x[0] + half, 0) : x0
  const rb = hip ? Math.max(x[1] - half, 0) : x1
  const back: Quad = [
    [x0, y0, low],
    [x1, y0, low],
    [rb, mid, ridge],
    [ra, mid, ridge],
  ]
  const front: Quad = [
    [x0, y1, low],
    [x1, y1, low],
    [rb, mid, ridge],
    [ra, mid, ridge],
  ]
  const end: [Point, Point, Point] = hip
    ? [
        [x1, y1, low],
        [x1, y0, low],
        [rb, mid, ridge],
      ]
    : [
        [x[1], y[1], top],
        [x[1], y[0], top],
        [x[1], mid, ridge],
      ]
  // Rangs parallèles à l'égout (tuiles) ou ondes dans le sens de la pente (tôle).
  const lerp = (p: Point, q: Point, t: number): Point => [
    p[0] + (q[0] - p[0]) * t,
    p[1] + (q[1] - p[1]) * t,
    p[2] + (q[2] - p[2]) * t,
  ]
  const rows = ([a, b, c, d]: Quad, k: number[]) => k.map((t) => line(lerp(a, d, t), lerp(b, c, t))).join('')
  const frontPattern = metal
    ? steps(x0, x1, 0.14)
        .map((u) => line([u, y1, low], [u, mid, ridge]))
        .join('')
    : rows(front, steps(0, 1, 0.13))
  const endPattern = hip
    ? metal
      ? steps(y0, y1, 0.14)
          .map((v) => line([x1, v, low], [rb, mid, ridge]))
          .join('')
      : rows([end[0], end[1], end[2], end[2]], steps(0, 1, 0.13))
    : ''
  return (
    <g data-part="toiture" data-roof={shape}>
      <path d={pathOf(frame, back)} fill={colors.dark} />
      <Slope frame={frame} points={end} fill={hip ? colors.dark : wall.fill[1]} pattern={endPattern} />
      <Slope frame={frame} points={front} fill={colors.slope} pattern={frontPattern} />
      <path
        d={pathOf(frame, [
          [x0, y1, low],
          [x1, y1, low],
          [x1, y1, low - 0.07],
          [x0, y1, low - 0.07],
        ])}
        fill={colors.edge}
      />
      <path
        d={
          hip
            ? line([x1, y1, low], [rb, mid, ridge]) + line([ra, mid, ridge], [rb, mid, ridge])
            : line([x1, y1, low], [x1, mid, ridge]) + line([x1, mid, ridge], [x1, y0, low])
        }
        stroke={colors.edge}
        strokeWidth={1.6}
        strokeLinecap="round"
      />
    </g>
  )
}
