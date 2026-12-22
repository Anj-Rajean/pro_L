import type { CharacteristicsForm as Form } from '../business/schemas'
export type Plan = {
  name: string
  style: string
  surface: number
  levels: number
  beds: number
  construction_type: Form['construction_type']
  roof_type: Form['roof_type']
  ratio: number
  // Chaque aile est décrite en coordonnées relatives au plan, puis normalisée par la surface totale.
  wings: [number, number, number, number, number, number][] // centre x,z, largeur, profondeur, étages maximum, pente
  feature: 'patio' | 'veranda' | 'gallery' | 'garage' | 'screen' | 'porch' | 'deck' | 'bare'
}
function plan(
  name: string,
  style: string,
  surface: number,
  levels: number,
  beds: number,
  construction_type: Form['construction_type'],
  roof_type: Form['roof_type'],
  ratio: number,
  feature: Plan['feature'],
  ...wings: Plan['wings']
): Plan {
  return { name, style, surface, levels, beds, construction_type, roof_type, ratio, feature, wings }
}
export const plans = [
  plan(
    'Compacte',
    'Maison compacte',
    72,
    1,
    2,
    'maconnerie_briques',
    'tole',
    1.13,
    'porch',
    [0, 0, 1, 1, 1, 0.48],
  ),
  plan(
    'Fihavanana',
    'Maison familiale',
    138,
    1,
    4,
    'maconnerie_briques',
    'tuiles',
    1.55,
    'deck',
    [-0.16, -0.09, 0.68, 0.82, 5, 0.48],
    [0.34, 0, 0.32, 1, 5, 0.65],
  ),
  plan(
    'Imerina',
    'Maison traditionnelle malgache',
    144,
    2,
    4,
    'maconnerie_briques',
    'tuiles',
    1.55,
    'gallery',
    [0, 0, 1, 1, 5, 0.86],
  ),
  plan(
    'Sava',
    'Maison contemporaine',
    106,
    1,
    3,
    'beton_arme',
    'dalle',
    1.65,
    'screen',
    [-0.18, -0.075, 0.64, 0.85, 5, -0.26],
    [0.32, 0, 0.36, 1, 5, -0.4],
  ),
  plan(
    'Nosy',
    'Villa moderne',
    268,
    2,
    5,
    'beton_arme',
    'dalle',
    2,
    'veranda',
    [0, -0.12, 0.48, 0.76, 5, 0.35],
    [-0.37, 0, 0.26, 1, 5, 0.45],
    [0.37, 0.09, 0.26, 0.82, 5, 0.45],
  ),
]
export function singleStorey(plan: Plan) {
  return plan.wings.every((wing) => wing[4] === 1)
}
export function selectedPlan(name: string | null) {
  return plans.find((p) => p.name === name) ?? defaultPlan
}
export function layout(plan: Plan, surface: number, levels: number, ratio: number) {
  const area = plan.wings.reduce((s, [, , w, d, n]) => s + w * d * Math.min(n, levels), 0)
  const depth = Math.sqrt(surface / (area * ratio)),
    width = depth * ratio
  return plan.wings.map(([x, z, w, d, n, pitch]) => ({
    x: x * width,
    z: z * depth,
    w: w * width,
    d: d * depth,
    n: Math.min(n, levels),
    pitch,
  }))
}
export type Design = {
  useAsset?: boolean
  galvanized?: boolean
  solar?: string | undefined
  plan: Plan
  form: Form
  height: number
  beds: number
  baths: number
  ratio: number
  land: number
  garage: boolean
  deck: boolean
  balcony: boolean
  angle: number
}
export function preset(p: Plan, region: Form['region']): Form {
  const { surface, levels, construction_type, roof_type } = p
  return {
    surface,
    levels,
    construction_type,
    roof_type,
    rooms: p.beds + 2,
    finish_level: 'standard',
    region,
  }
}
function familyPlan() {
  const family = plans.find((p) => p.name === 'Fihavanana')
  if (!family) throw new Error('Modèle familial manquant')
  return family
}
export const defaultPlan = familyPlan()
