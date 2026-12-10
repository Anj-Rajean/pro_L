import { HouseFacade } from './HouseFacade'
import { HouseDoor, HouseWindow } from './HouseOpenings'
import { FLOOR_H, onWall, pathOf } from './illustrationUtils'
import type { Box, FinishPreset, Frame, Range, Side, Skin } from './types'

export interface FloorPlan {
  /** Centres des fenêtres, façade avant gauche puis avant droite. */
  front: number[]
  side: number[]
  door: number
  /** Travée couverte par le parement d'accent, s'il y en a un. */
  accent: Range | null
}

/** Un niveau complet : murs, bandeau de plancher, ouvertures. Chaque niveau reste identifiable. */
export function HouseFloor({
  frame,
  house,
  level,
  preset,
  skin,
  plan,
}: {
  frame: Frame
  house: Box
  level: number
  preset: FinishPreset
  skin: Skin
  plan: FloorPlan
}) {
  const z0 = house.z[0] + level * FLOOR_H
  const box: Box = { x: house.x, y: house.y, z: [z0, z0 + FLOOR_H] }
  const ground = level === 0
  const luxury = preset.accent !== null
  const strip = (side: Side, z: Range, fill: string) => (
    <path d={pathOf(frame, onWall(box, side, side === 'left' ? box.x : box.y, z))} fill={fill} />
  )
  return (
    <g data-part="niveau" data-level={level} className="hi-level">
      <HouseFacade frame={frame} box={box} side="left" skin={skin} />
      <HouseFacade frame={frame} box={box} side="right" skin={skin} />
      {plan.accent && preset.accent ? (
        <HouseFacade frame={frame} box={box} side="left" skin={preset.accent} along={plan.accent} />
      ) : null}
      {ground && preset.plinth ? (
        <>
          <HouseFacade frame={frame} box={box} side="left" skin={preset.plinth} z={[z0, z0 + 0.16]} />
          <HouseFacade frame={frame} box={box} side="right" skin={preset.plinth} z={[z0, z0 + 0.16]} />
        </>
      ) : null}
      {!ground ? (
        <>
          {strip('left', [z0 - preset.band.height / 2, z0 + preset.band.height / 2], preset.band.color)}
          {strip('right', [z0 - preset.band.height / 2, z0 + preset.band.height / 2], preset.band.color)}
        </>
      ) : null}
      {plan.front
        .filter((c) => !(ground && Math.abs(c - plan.door) < 0.01))
        .filter((c) => !(plan.accent && c > plan.accent[0] && c < plan.accent[1]))
        .map((c) => (
          <HouseWindow
            key={`g${c}`}
            frame={frame}
            box={box}
            side="left"
            center={c}
            floor={z0}
            preset={preset}
            tall={luxury}
          />
        ))}
      {plan.side.map((c) => (
        <HouseWindow
          key={`d${c}`}
          frame={frame}
          box={box}
          side="right"
          center={c}
          floor={z0}
          preset={preset}
          tall={luxury && ground}
        />
      ))}
      {ground ? <HouseDoor frame={frame} box={box} center={plan.door} preset={preset} /> : null}
    </g>
  )
}
