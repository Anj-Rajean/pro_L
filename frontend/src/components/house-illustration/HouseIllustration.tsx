import { useId } from 'react'
import { finishPreset, groundSkin } from './finishingPresets'
import { HouseFloor, type FloorPlan } from './HouseFloor'
import { HouseRoof } from './HouseRoof'
import { HouseTerrain } from './HouseTerrain'
import { bays, frameOf, grow, layout, roofShapeOf, surfaceCategory, VIEW } from './illustrationUtils'
import type { HouseSpec, IllustrationSize } from './types'

import { cn } from '@/lib/cn'

const HEIGHT: Record<IllustrationSize, string> = {
  small: 'h-24',
  medium: 'h-44',
  large: 'h-64 sm:h-80',
}

/** Travées : une même configuration donne toujours le même dessin (aucun tirage au hasard). */
function planOf(spec: HouseSpec, house: ReturnType<typeof layout>['house']): FloorPlan {
  const front = bays(grow(house.x, -0.2), 1.25)
  const side = bays(grow(house.y, -0.25), 1.35)
  const door = front[Math.floor((front.length - 1) / 2)] ?? 0
  const luxury = spec.finishingLevel === 'haut_standing' && front.length >= 2
  const step = (house.x[1] - house.x[0] - 0.4) / front.length
  const last = front.at(-1) ?? 0
  return { front, side, door, accent: luxury ? [last - step / 2, house.x[1]] : null }
}

export type HouseIllustrationProps = HouseSpec & {
  progress?: number
  size?: IllustrationSize
  /** Mention « Illustration indicative » sous le dessin. */
  note?: boolean
  className?: string
}

/**
 * Maison isométrique dessinée d'après les caractéristiques du projet. Décorative et indicative :
 * ni plan, ni échelle architecturale. Le texte voisin porte l'information.
 */
export function HouseIllustration({
  progress,
  size = 'medium',
  note = false,
  className,
  ...spec
}: HouseIllustrationProps) {
  const { floors, house, site } = layout(spec)
  const frame = frameOf(spec)
  const preset = finishPreset(spec.wallMaterial, spec.finishingLevel)
  const plan = planOf(spec, house)
  const shape = roofShapeOf(spec)
  const top = floors - 1
  const id = useId()
  const reveal = progress === undefined ? null : Math.min(100, Math.max(0, progress))
  const drawing = (
    <>
      <HouseTerrain frame={frame} site={site} house={house} door={[plan.door - 0.25, plan.door + 0.25]} />
      {Array.from({ length: floors }, (_, level) => (
        <HouseFloor
          key={level}
          frame={frame}
          house={house}
          level={level}
          preset={preset}
          skin={level === 0 ? groundSkin(spec.wallMaterial, spec.finishingLevel, preset) : preset.wall}
          plan={plan}
        />
      ))}
      <HouseRoof
        frame={frame}
        house={house}
        shape={shape}
        material={spec.roofType}
        wall={top === 0 ? groundSkin(spec.wallMaterial, spec.finishingLevel, preset) : preset.wall}
        luxury={preset.accent !== null}
      />
    </>
  )
  const svg = (
    <svg
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      preserveAspectRatio="xMidYMax meet"
      aria-hidden="true"
      focusable="false"
      data-floors={floors}
      data-roof={shape}
      data-finish={spec.finishingLevel}
      data-category={surfaceCategory(spec.surface)}
      className={cn('house-ill block w-full', note ? 'min-h-0 flex-1' : (className ?? HEIGHT[size]))}
      fill="none"
      strokeLinejoin="round"
    >
      {reveal === null ? (
        drawing
      ) : (
        <>
          <defs>
            <g id={id}>{drawing}</g>
            <clipPath id={id + '-reveal'}>
              <rect width={VIEW.width} height={VIEW.height} y={VIEW.height * (1 - reveal / 100)} />
            </clipPath>
          </defs>
          <use href={'#' + id} opacity=".28" style={{ filter: 'grayscale(1)' }} />
          <use href={'#' + id} clipPath={'url(#' + id + '-reveal)'} data-progress={reveal} />
        </>
      )}
    </svg>
  )
  if (!note) return svg
  return (
    <figure className={cn('flex flex-col', className ?? HEIGHT[size])}>
      {svg}
      <figcaption className="text-caption text-label-3 pt-1 text-center">Illustration indicative</figcaption>
    </figure>
  )
}
