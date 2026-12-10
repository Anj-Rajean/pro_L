import type {
  Box,
  FinishingLevel,
  Frame,
  HouseSpec,
  Point,
  Range,
  RoofShape,
  RoofType,
  Side,
  WallMaterial,
} from './types'

/** Hauteur d'un niveau et du socle, dans les unités du dessin (1 unité ≈ 2 m). */
export const FLOOR_H = 1.45
export const PLINTH = 0.18
const UNIT_PER_M = 0.5
export const VIEW = { width: 480, height: 340, pad: 14 } as const

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n))

/** Catégorie visuelle : sert à la composition, pas à une échelle architecturale. */
export function surfaceCategory(surface: number) {
  if (surface < 50) return 'compacte'
  if (surface < 100) return 'petite'
  if (surface < 150) return 'familiale'
  if (surface < 250) return 'grande'
  if (surface <= 400) return 'spacieuse'
  return 'residence'
}

const ROOF_SHAPE: Record<RoofType, RoofShape> = { tole: 'gable', tuiles: 'hip', dalle: 'terrace' }
export const roofShapeOf = (spec: HouseSpec): RoofShape => spec.roofShape ?? ROOF_SHAPE[spec.roofType]

const FINISHES = ['economique', 'standard', 'haut_standing'] as const
const ROOFS = ['tole', 'tuiles', 'dalle'] as const
const WALLS = ['maconnerie_briques', 'beton_arme', 'bois', 'mixte'] as const
const pick = <T extends string>(list: readonly T[], value: string | null | undefined, fallback: T): T =>
  (list as readonly string[]).includes(value ?? '') ? (value as T) : fallback

/** Caractéristiques telles que l'API les renvoie : valeurs inconnues ramenées à une valeur neutre. */
export function specOf(c: {
  surface: number
  levels: number
  roof_type: string
  construction_type: string
  finish_level?: string | null
  land_area?: number | null
}): HouseSpec {
  return {
    surface: Number.isFinite(c.surface) ? c.surface : 0,
    floorCount: c.levels,
    finishingLevel: pick<FinishingLevel>(FINISHES, c.finish_level, 'standard'),
    roofType: pick<RoofType>(ROOFS, c.roof_type, 'tole'),
    wallMaterial: pick<WallMaterial>(WALLS, c.construction_type, 'mixte'),
    landArea: c.land_area ?? null,
  }
}

/** Emprise et terrain, centrés sur l'origine. Plus la maison est grande, plus elle s'allonge. */
export function layout(spec: HouseSpec) {
  const floors = clamp(Math.round(spec.floorCount) || 1, 1, 6)
  const surface = clamp(spec.surface, 9, 2000)
  const footprint = surface / floors
  const ratio = clamp(1.1 + (surface - 50) / 900, 1.1, 1.6)
  const halfX = clamp((Math.sqrt(footprint * ratio) / 2) * UNIT_PER_M, 0.9, 5.2)
  const halfY = clamp((Math.sqrt(footprint / ratio) / 2) * UNIT_PER_M, 0.8, 3.6)
  const house: Box = { x: [-halfX, halfX], y: [-halfY, halfY], z: [PLINTH, PLINTH + floors * FLOOR_H] }
  // Terrain : surface connue, sinon une marge régulière ; toujours plus grand que la maison.
  const land = spec.landArea ? (Math.sqrt(spec.landArea) / 2) * UNIT_PER_M : 0
  const lx = land ? clamp(land * 1.12, halfX + 0.7, halfX * 2.2 + 1) : halfX + 1.3
  const ly = land ? clamp(land / 1.12, halfY + 0.9, halfY * 2.2 + 1) : halfY + 1.5
  return { floors, house, site: { x: [-lx, lx], y: [-ly, ly] } as { x: Range; y: Range } }
}

/** Hauteur de la toiture au-dessus des murs. */
export function roofRise(shape: RoofShape, { x, y }: Box) {
  const depth = y[1] - y[0]
  if (shape === 'gable') return depth * 0.34
  if (shape === 'hip') return Math.min(depth, x[1] - x[0]) * 0.34
  if (shape === 'shed') return depth * 0.15 + 0.1
  return 0.28
}

/** Projection isométrique : x vers la droite, y vers la gauche, z vers le haut. */
const iso = ([x, y, z]: Point) => [(x - y) * 0.866, (x + y) * 0.5 - z] as const

function bounds(points: Point[]) {
  const p = points.map(iso)
  const us = p.map(([u]) => u)
  const vs = p.map(([, v]) => v)
  return {
    u: [Math.min(...us), Math.max(...us)] as Range,
    v: [Math.min(...vs), Math.max(...vs)] as Range,
  }
}

const corners = ({ x, y }: { x: Range; y: Range }, z: number): Point[] =>
  x.flatMap((a) => y.map((b): Point => [a, b, z]))

/** Points extrêmes d'une maison, toiture et terrain compris. */
function extent(spec: HouseSpec) {
  const { house, site } = layout(spec)
  const top = house.z[1] + roofRise(roofShapeOf(spec), house) + 0.4
  const grown = {
    x: [house.x[0] - 0.5, house.x[1] + 0.5] as Range,
    y: [house.y[0] - 0.5, house.y[1] + 0.5] as Range,
  }
  return bounds([...corners(site, -0.25), ...corners(grown, top)])
}

/** Maison de référence : une maison plus petite paraît plus petite dans le même cadre. */
const REFERENCE = extent({
  surface: 160,
  floorCount: 2,
  finishingLevel: 'standard',
  roofType: 'tuiles',
  wallMaterial: 'mixte',
})

/** Cadre fixe (viewBox constant) : seule l'échelle change, ce qui permet des transitions douces. */
export function frameOf(spec: HouseSpec): Frame & { scale: number } {
  const own = extent(spec)
  const fit = (b: typeof own) =>
    Math.min(
      (VIEW.width - 2 * VIEW.pad) / (b.u[1] - b.u[0]),
      (VIEW.height - 2 * VIEW.pad) / (b.v[1] - b.v[0]),
    )
  const scale = Math.min(fit(own), fit(REFERENCE))
  const ox = VIEW.width / 2 - ((own.u[0] + own.u[1]) / 2) * scale
  const oy = VIEW.height - VIEW.pad - own.v[1] * scale
  return {
    scale,
    project: (p) => {
      const [u, v] = iso(p)
      return [ox + u * scale, oy + v * scale]
    },
  }
}

export function pathOf(frame: Frame, points: Point[], closed = true) {
  const d = points
    .map((p, i) => {
      const [x, y] = frame.project(p)
      return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`
    })
    .join('')
  return closed ? `${d}Z` : d
}

/** Les trois faces visibles d'un pavé. */
export function boxFaces({ x, y, z }: Box) {
  return {
    left: [
      [x[0], y[1], z[0]],
      [x[1], y[1], z[0]],
      [x[1], y[1], z[1]],
      [x[0], y[1], z[1]],
    ] as Point[],
    right: [
      [x[1], y[1], z[0]],
      [x[1], y[0], z[0]],
      [x[1], y[0], z[1]],
      [x[1], y[1], z[1]],
    ] as Point[],
    top: [
      [x[0], y[1], z[1]],
      [x[1], y[1], z[1]],
      [x[1], y[0], z[1]],
      [x[0], y[0], z[1]],
    ] as Point[],
  }
}

export const grow = ([a, b]: Range, by: number): Range => [a - by, b + by]

/** Rectangle posé sur une façade : `along` suit x à gauche, y à droite. */
export function onWall({ x, y }: Box, side: Side, [a, b]: Range, [z0, z1]: Range): Point[] {
  return side === 'left'
    ? [
        [a, y[1], z0],
        [b, y[1], z0],
        [b, y[1], z1],
        [a, y[1], z1],
      ]
    : [
        [x[1], a, z0],
        [x[1], b, z0],
        [x[1], b, z1],
        [x[1], a, z1],
      ]
}

/** Travées régulières d'une façade : centres des ouvertures. */
export function bays([a, b]: Range, spacing: number) {
  const n = Math.max(1, Math.round((b - a) / spacing))
  const step = (b - a) / n
  return Array.from({ length: n }, (_, i) => a + (i + 0.5) * step)
}

export function steps(from: number, to: number, gap: number) {
  return Array.from({ length: Math.max(0, Math.ceil((to - from) / gap) - 1) }, (_, i) => from + (i + 1) * gap)
}

/** Assombrit (k < 1) ou éclaircit (k > 1) une couleur #rrggbb. */
export function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16)
  const c = [16, 8, 0]
    .map((s) => (n >> s) & 255)
    .map((v) => clamp(Math.round(k > 1 ? v + (255 - v) * (k - 1) : v * k), 0, 255))
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}
