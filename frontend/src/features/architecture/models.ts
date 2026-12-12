import type { CharacteristicsForm as Form } from '../business/schemas'
type Plan = {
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
    'Sava',
    'Contemporaine minimaliste',
    106,
    1,
    3,
    'beton_arme',
    'dalle',
    1.65,
    'screen',
    [-0.18, 0, 0.64, 0.85, 5, 0],
    [0.32, 0.12, 0.36, 1, 1, 0],
  ),
  plan(
    'Ravina',
    'Moderne tropicale',
    128,
    1,
    3,
    'bois',
    'tole',
    1.9,
    'veranda',
    [0, -0.12, 0.54, 0.75, 5, 0.22],
    [-0.385, 0, 0.23, 1, 1, 0.36],
    [0.385, 0, 0.23, 1, 1, 0.36],
  ),
  plan(
    'Imerina',
    'Tradition malgache',
    144,
    2,
    4,
    'maconnerie_briques',
    'tuiles',
    1.25,
    'gallery',
    [0, 0, 1, 1, 5, 0.86],
  ),
  plan(
    'Vato',
    'Villa à étage',
    186,
    2,
    4,
    'maconnerie_briques',
    'dalle',
    1.6,
    'garage',
    [0.19, 0, 0.62, 1, 5, 0],
    [-0.31, 0.1, 0.38, 0.8, 1, 0],
  ),
  plan(
    'Ala',
    'Scandinave',
    94,
    1,
    2,
    'bois',
    'tole',
    1.14,
    'deck',
    [-0.19, 0, 0.62, 1, 5, 1.08],
    [0.31, -0.15, 0.38, 0.7, 1, 0.74],
  ),
  plan(
    'Mizu',
    'Japonaise minimaliste',
    116,
    1,
    2,
    'bois',
    'tuiles',
    2,
    'screen',
    [0, 0.1, 0.45, 0.8, 5, 0.25],
    [-0.3625, -0.15, 0.275, 0.7, 1, 0.25],
    [0.3625, -0.15, 0.275, 0.7, 1, 0.25],
  ),
  plan(
    'Oliva',
    'Méditerranéenne',
    162,
    2,
    4,
    'beton_arme',
    'tuiles',
    1.7,
    'patio',
    [-0.28, 0, 0.44, 1, 5, 0.42],
    [0.22, -0.12, 0.56, 0.76, 1, 0.26],
  ),
  plan(
    'Horizon',
    'Moderne à toit plat',
    132,
    1,
    3,
    'beton_arme',
    'dalle',
    2.1,
    'patio',
    [0, 0, 1, 0.65, 5, 0],
    [0.26, -0.475, 0.48, 0.3, 1, 0],
  ),
  plan(
    'Tendry',
    'Moderne à toit incliné',
    98,
    1,
    3,
    'maconnerie_briques',
    'tole',
    1.45,
    'porch',
    [0.22, 0, 0.56, 1, 5, -0.32],
    [-0.28, 0.08, 0.44, 0.72, 1, -0.18],
  ),
  plan(
    'Akany',
    'Compacte économique',
    46,
    1,
    1,
    'maconnerie_briques',
    'tole',
    0.87,
    'bare',
    [0, 0, 1, 1, 5, 0.44],
  ),
  plan(
    'Fihavanana',
    'Familiale avec terrasse',
    138,
    1,
    4,
    'maconnerie_briques',
    'tuiles',
    1.55,
    'deck',
    [0, 0.06, 0.68, 0.88, 5, 0.48],
    [0, -0.54, 1, 0.32, 1, 0.28],
  ),
  plan(
    'Rivotra',
    'Bioclimatique',
    112,
    1,
    3,
    'bois',
    'tole',
    1.85,
    'screen',
    [-0.25, 0.09, 0.5, 0.82, 5, -0.27],
    [0.25, -0.09, 0.5, 0.82, 1, -0.42],
  ),
  plan(
    'Nosy',
    'Villa haut de gamme',
    268,
    2,
    5,
    'beton_arme',
    'dalle',
    2,
    'veranda',
    [0, -0.12, 0.48, 0.76, 5, 0],
    [-0.37, 0, 0.26, 1, 1, 0],
    [0.37, 0.09, 0.26, 0.82, 5, 0],
  ),
  plan(
    'Forge',
    'Industrielle contemporaine',
    154,
    1,
    3,
    'maconnerie_briques',
    'tole',
    1.5,
    'bare',
    [-0.33, 0, 0.34, 1, 5, -0.49],
    [0, 0, 0.32, 1, 1, -0.49],
    [0.33, 0, 0.34, 1, 1, -0.49],
  ),
  plan(
    'Tokotany',
    'En L avec jardin intérieur',
    126,
    1,
    3,
    'maconnerie_briques',
    'tuiles',
    1.32,
    'patio',
    [-0.21, -0.25, 0.58, 0.5, 5, 0.37],
    [0.29, 0, 0.42, 1, 1, 0.58],
  ),
]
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
