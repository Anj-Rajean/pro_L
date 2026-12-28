/** Réponses de l'API d'IA (backend/app/ai) : projet par ml_complet et ml02_v2, étapes et tâches par ML04 à ML07. */
export interface AiCatalog {
  models: { code: string; name: string; available: boolean }[]
  building_types: Record<string, string>
  regions: string[]
  /** Valeurs admises par ml_complet, bornes du domaine d'entraînement, maison de référence, libellés. */
  v2_choices: Record<string, Record<string, string>>
  v2_bounds: Record<string, [number, number]>
  v2_defaults: Record<string, string | number>
  v2_labels: Record<string, string>
  /** Variables des modèles v2 hors caractéristiques classiques (formulaire avancé et « Détails du projet »). */
  v2_detail_fields: string[]
  stages: Record<string, string>
  tasks: Record<string, string>
  task_units: Record<string, string>
  task_stages: Record<string, string[]>
  task_materials: Record<string, string[]>
  ml06_tasks: string[]
  /** Tâches dont ML07 donne la quantité totale. */
  ml07_tasks: string[]
  /** ML07 par « étape-tâche » : écart habituel (null : non mesuré) et données à demander. */
  task_quantities: Record<string, { gap_percent: number | null; inputs: AiQuantityInput[] }>
  /** Mesures du plan par tâche ; une clé « E03-T03 » l'emporte sur « T03 ». */
  task_measurements: Record<string, AiMeasure[]>
  notice: string
}

export interface AiMeasure {
  name: string
  label: string
  unit: string
  maximum: number
  whole: boolean
  default: number | null
  known: 'surface' | 'footprint' | null
  hint: string | null
}

export interface AiQuantityInput extends AiMeasure {
  /** Tâches du projet (« E02-T03 ») dont la quantité prévue donne déjà cette valeur. */
  tasks: string[]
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
  v03?: {
    cost_mga: number
    duration_months: number
    quantities: AiMaterial[]
    warnings: string[]
    notice: string
  } | null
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
  /** Modèle relationnel ; absent hors de son domaine (45 à 500 m²) ou s'il n'est pas installé. */
  relational?: AiRelational | null
  adaptations: string[]
  warnings: string[]
  model_version: string
  notice: string
}

/** Modèle relationnel : coûts par poste, 14 étapes (E01 études et permis à part), matériaux par étape. */
export interface AiRelational {
  costs: { code: string; label: string; amount_mga: number }[]
  total_mga: number
  cost_m2_mga: number
  admin_days: number
  works_days: number
  calendar_days: number
  calendar_months: number
  stages: { code: string; label: string; days: number }[]
  materials: {
    stage_code: string
    stage_label: string
    code: string
    name: string
    unit: string
    quantity: number
    unit_price_mga: number
    cost_mga: number
  }[]
  materials_cost_mga: number
  warnings: string[]
  model_version: string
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
  cost?: AiTaskCost | null
  warnings: string[]
  notice: string
}

/** Calcul du serveur : heures et matériaux prédits × prix de référence. */
export interface AiTaskCost {
  labour_mga: number
  materials_mga: number
  total_mga: number
  lines: (AiMaterial & { unit_price_mga: number; cost_mga: number })[]
  unpriced: string[]
  basis: string
}

/** ML07 : quantité pour tout le bâtiment et fourchette observée. */
export interface AiQuantityResult {
  unit: string
  quantity: number
  /** « devis » : estimation avec fourchette ; « metre » : calcul avec sa formule. */
  method: 'devis' | 'metre'
  low: number | null
  high: number | null
  /** Métré : la formule. Estimation : les données du bâtiment utilisées. */
  formula: string | null
  projects: number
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
