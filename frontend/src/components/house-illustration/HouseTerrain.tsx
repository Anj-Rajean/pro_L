import { boxFaces, pathOf } from './illustrationUtils'
import type { Box, Frame, Range } from './types'

/** Socle du terrain, ombre portée discrète et allée jusqu'à la porte. */
export function HouseTerrain({
  frame,
  site,
  house,
  door,
}: {
  frame: Frame
  site: { x: Range; y: Range }
  house: Box
  door: Range
}) {
  const ground = boxFaces({ ...site, z: [-0.22, 0] })
  const { x, y } = house
  const shadow = 0.7
  return (
    <g data-part="terrain">
      <path d={pathOf(frame, ground.left)} className="fill-separator-strong" />
      <path
        d={pathOf(frame, ground.right)}
        className="fill-separator-strong"
        style={{ filter: 'brightness(0.92)' }}
      />
      <path
        d={pathOf(frame, ground.top)}
        className="fill-surface-2 stroke-separator-strong"
        strokeWidth={1}
      />
      <path
        d={pathOf(frame, [
          [x[1], y[1], 0],
          [x[1] + shadow, y[1] - 0.2, 0],
          [x[1] + shadow, y[0] + shadow * 0.4, 0],
          [x[1], y[0], 0],
        ])}
        fill="#000"
        fillOpacity={0.08}
      />
      <path
        d={pathOf(frame, [
          [door[0], y[1], 0],
          [door[1], y[1], 0],
          [door[1], site.y[1], 0],
          [door[0], site.y[1], 0],
        ])}
        className="fill-separator"
      />
    </g>
  )
}
