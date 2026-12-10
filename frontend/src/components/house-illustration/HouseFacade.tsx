import { onWall, pathOf, steps } from './illustrationUtils'
import type { Box, Frame, Range, Side, Skin } from './types'

/** Traits réguliers d'un revêtement : rangs de briques, lames de bois, assises de pierre. */
function textureLines(frame: Frame, box: Box, side: Side, skin: Skin, [a, b]: Range, [z0, z1]: Range) {
  const at = (along: number, z: number) =>
    side === 'left' ? ([along, box.y[1], z] as const) : ([box.x[1], along, z] as const)
  const seg = (p: readonly [number, number, number], q: readonly [number, number, number]) =>
    pathOf(frame, [p, q], false)
  if (skin.texture === 'brick') return steps(z0, z1, 0.15).map((z) => seg(at(a, z), at(b, z)))
  if (skin.texture === 'wood') return steps(a, b, 0.16).map((u) => seg(at(u, z0), at(u, z1)))
  if (skin.texture === 'stone')
    return [
      ...steps(z0, z1, 0.24).map((z) => seg(at(a, z), at(b, z))),
      ...steps(z0, z1, 0.24).flatMap((z, i) =>
        steps(a, b, 0.5).map((u) => seg(at(u + (i % 2) * 0.25, z), at(u + (i % 2) * 0.25, z + 0.24))),
      ),
    ]
  return []
}

/** Pan de façade : teinte éclairée ou à l'ombre selon le côté, revêtement léger. */
export function HouseFacade({
  frame,
  box,
  side,
  skin,
  along,
  z,
}: {
  frame: Frame
  box: Box
  side: Side
  skin: Skin
  along?: Range
  z?: Range
}) {
  const span = along ?? (side === 'left' ? box.x : box.y)
  const height = z ?? box.z
  const lines = textureLines(frame, box, side, skin, span, height)
  return (
    <g data-texture={skin.texture === 'none' ? undefined : skin.texture}>
      <path d={pathOf(frame, onWall(box, side, span, height))} fill={skin.fill[side === 'left' ? 0 : 1]} />
      {lines.length ? <path d={lines.join('')} stroke="#000" strokeOpacity={0.13} strokeWidth={0.8} /> : null}
    </g>
  )
}
