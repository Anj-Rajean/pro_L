/** Réponses de l'API d'IA (backend/app/ai) : projet par ml_complet et ml02_v2, étapes et tâches par ML04 à ML06. */
export interface AiCatalog {
  models: { code: string; name: string; available: boolean }[]
  building_types: Record<string, string>
  regions: string[]
  /** Valeurs admises par ml_complet, bornes du domaine d'entraînement, maison de référence, libellés. */
  v2_choices: Record<string, Record<string, string>>
  v2_bounds: Record<string, [number, number]>
  v2_defaults: Record<string, string | number>
  v2_labels: Record<string, string>
  /** Variables que la simulation classique ne renseigne pas (section « Détails du projet »). */
  v2_detail_fields: string[]
  stages: Record<string, string>
  tasks: Record<string, string>
  task_units: Record<string, string>
  task_stages: Record<string, string[]>
  task_materials: Record<string, string[]>
  ml06_tasks: string[]
  notice: string
}

export interface AiMaterial {
  code: string
  label: string
  unit: string
  quantity: number
}

export interface AiMaterialCosts {
  structural_m2_mga: number
  finishing_m2_mga: number
  total_m2_mga: number
  structural_mga: number
  finishing_mga: number
  total_mga: number
}

export interface AiProjectResult {
  cost_mga: number
  cost_m2_mga: number
  duration_structural_days: number
  duration_finishing_days: number
  duration_total_days: number
  duration_months: number
  /** ML3 : quantités pour toute la surface (les quantités nulles sont omises). */
  quantities: AiMaterial[]
  purchase_order: AiPurchaseOrder
  /** Effectif moyen selon le référentiel main-d'œuvre de la plateforme. */
  labour: { workers: number; worker_days: number; basis: string } | null
  /** Absent si une valeur saisie n'existe pas dans le modèle des coûts. */
  material_costs: AiMaterialCosts | null
  adaptations: string[]
  warnings: string[]
  model_version: string
  notice: string
}

export interface AiPurchaseOrder {
  rebars: { diameter: string; usage: string; weight_kg: number; bars: number }[]
  total_bars: number
  sand_trucks: number
  gravel_trucks: number
  tile_glue_bags: number
}

export interface AiStageResult {
  duration_days: number
  warnings: string[]
  notice: string
}

export interface AiTaskResult {
  unit: string
  labour_hours: number
  duration_days: number
  materials: AiMaterial[] | null
  warnings: string[]
  notice: string
}

export const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
].map((label, i) => ({ value: String(i + 1), label }))

export const toOptions = (record: Record<string, string>) =>
  Object.entries(record).map(([value, label]) => ({ value, label }))

/** Champ numérique facultatif : vide → null (le serveur complète et le signale). */
export function optionalNumber(value: string): number | null {
  const n = Number(value.replace(',', '.'))
  return value.trim() === '' || Number.isNaN(n) ? null : n
}
