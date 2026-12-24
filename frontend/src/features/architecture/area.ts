import type { V2Values } from '../ai/aiDetails'
export const levelOptions = ['RDC', 'R+1', 'R+2', 'R+3'].map((label, index) => ({
  label,
  value: String(index + 1),
}))

// Les URL, les validations et l’API conservent toujours la surface totale.
export function totalArea(area: string, levels: number) {
  return area ? String(Number((Number(area) * levels).toPrecision(14))) : ''
}
export function floorArea(total: number, levels: number) {
  return Number((total / levels).toPrecision(14))
}

export function perFloor(values: V2Values) {
  return values.surface_habitable_m2
    ? String(floorArea(Number(values.surface_habitable_m2.replace(',', '.')), Number(values.nb_niveaux)))
    : ''
}

export function withLevels(values: V2Values, levels: string) {
  return { ...values, nb_niveaux: levels, surface_habitable_m2: totalArea(perFloor(values), Number(levels)) }
}
