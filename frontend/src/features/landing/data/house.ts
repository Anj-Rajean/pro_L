import { layout, selectedPlan, type Plan } from '../../architecture/models'
import type { V2Values } from '../../ai/aiDetails'
/** États de la maison, du terrain nu aux finitions. */
export const HOUSE = { terrain: 0, plan: 1, fondations: 2, murs: 3, toiture: 4, finie: 5 } as const

export type Range = readonly [from: number, to: number]
export type Material = 'blanc' | 'anthracite' | 'bois' | 'brique' | 'beton'
export type Roof = 'tole' | 'tuiles' | 'dalle'
/** Élément posé sur une façade : étendue horizontale puis verticale, dans les unités du modèle. */
export type Opening = readonly [
  kind: 'verre' | 'porte' | 'garage' | 'ombre' | Material,
  along: Range,
  z: Range,
]

export interface Volume {
  x: Range
  y: Range
  z: Range
  wall: Material
  roof?: Roof
  /** Façade avant gauche (le long de x) et avant droite (le long de y). */
  left?: Opening[]
  right?: Opening[]
  solar?: boolean
}
/** Garde-corps vitré sur les bords avant d'une terrasse. */
export interface Rail {
  rail: 'gauche' | 'deux'
  x: Range
  y: Range
  z: number
}
export interface HouseModel {
  levels: number
  name: string
  /** Du fond vers l'avant et du bas vers le haut : chaque élément recouvre les précédents. */
  parts: (Volume | Rail)[]
  pool?: { x: Range; y: Range }
  deck?: { x: Range; y: Range }
  trees?: { x: number; y: number; size: number }[]
}

// Les miniatures et l'animation du chantier reprennent les ailes du même plan que la scène 3D.
export function illustration(plan: Plan, values: V2Values = {}): HouseModel {
  const levels = Number(values.nb_niveaux) || plan.levels
  const surface = Math.max(
    1,
    Math.min(2000, Number(values.surface_habitable_m2?.replace(',', '.')) || plan.surface),
  )
  const ratio = plan.ratio * (0.94 + Math.min(0.18, surface / levels / 900))
  const wings = layout(plan, surface, levels, ratio)
  const span = Math.max(...wings.map((a) => Math.max(Math.abs(a.x) * 2 + a.w, Math.abs(a.z) * 2 + a.d)))
  const scale = 7.5 / span
  const parts: HouseModel['parts'] = []
  const wall =
    values.materiau_mur_principal ??
    (plan.construction_type === 'beton_arme' ? 'parpaing_creux' : 'brique_cuite')
  const roof = values.type_toiture
  const height = Math.min(3, Math.max(1.5, (Number(values.hauteur_sous_plafond_m) || 2.8) * scale))
  const wide = values.standing !== 'economique' && plan.feature !== 'gallery'
  for (const [i, wing] of wings.entries()) {
    const x: Range = [(wing.x - wing.w / 2) * scale, (wing.x + wing.w / 2) * scale]
    const y: Range = [(wing.z - wing.d / 2) * scale, (wing.z + wing.d / 2) * scale]
    const w = x[1] - x[0],
      d = y[1] - y[0]
    for (let level = 0; level < wing.n; level++) {
      const base = 0.3 + level * height
      const bays = Math.max(1, Math.round(w / 2))
      const left: Opening[] = Array.from({ length: bays }, (_, j) => {
        const door = !i && !level && !j
        const mid = x[0] + (w * (j + 0.5)) / bays
        const half = (w / bays) * (wide && !door ? 0.39 : 0.23)
        return [
          door ? 'porte' : 'verre',
          [mid - half, mid + half],
          [base + (door ? 0 : wide ? 0.12 : 0.33) * height, base + 0.86 * height],
        ]
      })
      const volume: Volume = {
        x,
        y,
        z: [base, base + height],
        wall: wall === 'bois' ? 'bois' : wall === 'brique_cuite' ? 'brique' : i ? 'blanc' : 'beton',
        left,
        right: [['verre', [y[0] + d * 0.2, y[1] - d * 0.2], [base + 0.38 * height, base + 0.8 * height]]],
      }
      if (level === wing.n - 1) {
        volume.roof = roof
          ? roof === 'tuile'
            ? 'tuiles'
            : roof === 'dalle_beton'
              ? 'dalle'
              : 'tole'
          : plan.roof_type
        volume.solar = !!values.installation_solaire && values.installation_solaire !== 'aucune'
      }
      parts.push(volume)
      if (
        !i &&
        level > 0 &&
        (plan.feature === 'gallery' || plan.feature === 'veranda' || values.standing === 'haut_standing')
      )
        parts.push({ rail: 'gauche', x, y: [y[1], y[1] + 0.45], z: base })
    }
  }
  return {
    parts,
    levels,
    name: plan.name,
    trees: [
      { x: -4, y: -1, size: 0.9 },
      { x: 4, y: -2, size: 1.1 },
    ],
  }
}
export const MODELS = {
  family: illustration(selectedPlan('Fihavanana')),
  traditional: illustration(selectedPlan('Imerina')),
  villa: illustration(selectedPlan('Nosy')),
}
