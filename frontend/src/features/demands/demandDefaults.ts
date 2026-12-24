import { simulationRooms, suggestedRooms } from './bedrooms'
import { simulationStart } from './demandMonth'
import type { Simulation } from '../business/types'
import { CHARACTERISTICS_DEFAULTS } from '../business/schemas'
import type { DemandFormInput } from './demandSchema'

const EMPTY: DemandFormInput = {
  ...CHARACTERISTICS_DEFAULTS,
  rooms: suggestedRooms(CHARACTERISTICS_DEFAULTS.surface, CHARACTERISTICS_DEFAULTS.levels),
  title: '',
  description: '',
  address: '',
  city: '',
  land_area: Number.NaN,
  budget: Number.NaN,
  desired_start: '',
}

export function demandDefaults(sim?: Simulation): DemandFormInput {
  return sim
    ? {
        ...EMPTY,
        house_model: sim.house_model ?? undefined,
        surface: sim.surface,
        levels: sim.levels,
        rooms: simulationRooms(sim),
        construction_type: sim.construction_type as DemandFormInput['construction_type'],
        roof_type: sim.roof_type as DemandFormInput['roof_type'],
        finish_level: sim.finish_level as DemandFormInput['finish_level'],
        region: (sim.region ?? '') as DemandFormInput['region'],
        desired_start: simulationStart(sim.ai_parameters?.details),
        title: sim.label ?? '',
      }
    : EMPTY
}
