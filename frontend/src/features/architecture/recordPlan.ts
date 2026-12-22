import { selectedPlan } from './models'

export type HouseRecord = {
  house_model?: string | null
  surface: number
  levels: number
  rooms?: number
  construction_type: string
  roof_type: string
  finish_level?: string
  ai_parameters?: Record<string, unknown> | null
  land_area?: number | null
}

// Les anciens dossiers n'ont pas de style enregistré. Leur aperçu reste indicatif.
export function planFor(record: HouseRecord) {
  if (record.house_model) return selectedPlan(record.house_model)
  if (record.finish_level === 'haut_standing') return selectedPlan('Nosy')
  if (record.roof_type === 'dalle') return selectedPlan('Sava')
  if (record.levels === 1 && record.surface <= 80) return selectedPlan('Compacte')
  if (record.construction_type === 'maconnerie_briques' && record.roof_type === 'tuiles')
    return selectedPlan('Imerina')
  return selectedPlan(null)
}
