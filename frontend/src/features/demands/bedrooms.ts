import { COMMON_ROOMS, layoutMinimums, roomArea, roomBounds, suggestedBedrooms } from '../ai/aiDetails'
import type { Simulation } from '../business/types'

// Les bornes par défaut de roomBounds correspondent au catalogue V2 de l’API.
const catalog = { v2_bounds: {} }

function detail(simulation: Simulation | undefined, key: string) {
  const details = simulation?.ai_parameters?.details
  if (!details || typeof details !== 'object') return undefined
  const value = Number((details as Record<string, unknown>)[key])
  return Number.isInteger(value) && value > 0 ? value : undefined
}

export function simulationRooms(simulation: Simulation) {
  const bedrooms = detail(simulation, 'nb_chambres')
  return bedrooms === undefined ? simulation.rooms : bedrooms + COMMON_ROOMS
}

export function demandLayout(surface: number, levels: number, source?: Simulation) {
  // Le simulateur démarre avec une salle d’eau par niveau. Pour un ancien total
  // non divisible, il conserve le nombre de salles d’eau lors d'un changement de niveaux.
  const original = detail(source, 'nb_sdb_wc')
  const initialLevels = source?.levels ?? levels
  const count =
    original === undefined
      ? levels
      : original % initialLevels === 0
        ? (original / initialLevels) * levels
        : original
  const bathrooms = Math.max(layoutMinimums(levels).nb_sdb_wc, count)
  const values = {
    surface_habitable_m2: String(surface),
    nb_niveaux: String(levels),
    nb_sdb_wc: String(bathrooms),
  }
  const bounds = roomBounds(catalog, values, 'nb_chambres')
  const minimumSurface = (bedrooms: number) => Math.max(40, 20 * levels, roomArea(bedrooms, bathrooms))
  return { bounds, bathrooms, minimumSurface, values }
}

export function suggestedRooms(surface: number, levels: number) {
  const { values } = demandLayout(surface, levels)
  return Number(suggestedBedrooms(catalog, values)) + COMMON_ROOMS
}
