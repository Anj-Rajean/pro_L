import { GLASS } from './finishingPresets'
import { onWall, pathOf } from './illustrationUtils'
import type { Box, FinishPreset, Frame, Side } from './types'

/** Fenêtre centrée en `center` sur la façade, posée à `sill` au-dessus du plancher `floor`. */
export function HouseWindow({
  frame,
  box,
  side,
  center,
  floor,
  preset,
  tall = false,
}: {
  frame: Frame
  box: Box
  side: Side
  center: number
  floor: number
  preset: FinishPreset
  tall?: boolean
}) {
  const { width, height, sill, trim, frame: stroke } = preset.window
  const h = tall ? 1.15 : height
  const z0 = floor + (tall ? 0.12 : 0.5)
  const span = [center - width / 2, center + width / 2] as const
  const glass = pathOf(frame, onWall(box, side, span, [z0, z0 + h]))
  return (
    <g data-part="fenetre">
      {trim ? (
        <path
          d={pathOf(frame, onWall(box, side, [span[0] - 0.06, span[1] + 0.06], [z0 - 0.06, z0 + h + 0.06]))}
          fill={trim}
        />
      ) : null}
      <path d={glass} fill={GLASS[side === 'left' ? 0 : 1]} stroke={stroke} strokeWidth={1.1} />
      <path
        d={pathOf(frame, onWall(box, side, [center, center], [z0, z0 + h]), false)}
        stroke={stroke}
        strokeWidth={0.9}
      />
      {sill ? (
        <path
          d={pathOf(frame, onWall(box, side, [span[0] - 0.08, span[1] + 0.08], [z0 - sill, z0]))}
          fill="#ffffff"
          stroke="#000"
          strokeOpacity={0.12}
          strokeWidth={0.6}
        />
      ) : null}
    </g>
  )
}

/** Porte d'entrée, sur la façade avant gauche. */
export function HouseDoor({
  frame,
  box,
  center,
  preset,
}: {
  frame: Frame
  box: Box
  center: number
  preset: FinishPreset
}) {
  const { color, frame: edge, width, sidelight } = preset.door
  const z0 = box.z[0]
  const span = [center - width / 2, center + width / 2] as const
  return (
    <g data-part="porte">
      <path
        d={pathOf(frame, onWall(box, 'left', [span[0] - 0.05, span[1] + 0.05], [z0, z0 + 1.12]))}
        fill={edge}
      />
      <path d={pathOf(frame, onWall(box, 'left', span, [z0, z0 + 1.07]))} fill={color} />
      <path
        d={pathOf(frame, onWall(box, 'left', [span[1] - 0.12, span[1] - 0.1], [z0 + 0.48, z0 + 0.6]))}
        fill="#d9d4cc"
      />
      {sidelight ? (
        <path
          d={pathOf(frame, onWall(box, 'left', [span[1] + 0.05, span[1] + 0.2], [z0, z0 + 1.07]))}
          fill={GLASS[0]}
          stroke={edge}
          strokeWidth={1}
        />
      ) : null}
    </g>
  )
}
