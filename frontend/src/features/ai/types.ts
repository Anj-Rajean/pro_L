/** Réponses de l'API des modèles ML01 à ML06 (backend/app/ai). */
export interface AiCatalog {
  models: { code: string; name: string; available: boolean }[]
  building_types: Record<string, string>
  regions: string[]
  trained_regions: string[]
  optional_choices: Record<string, Record<string, string>>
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

export interface AiProjectResult {
  cost_mga: number
  cost_m2_mga: number
  duration_months: number
  materials: AiMaterial[]
  completed: { field: string; value: string }[]
  warnings: string[]
  notice: string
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

export const OPTIONAL_FIELDS: { name: string; label: string }[] = [
  { name: 'finishing_level', label: 'Niveau de finition' },
  { name: 'structure_type', label: 'Structure' },
  { name: 'foundation_type', label: 'Fondations' },
  { name: 'wall_material', label: 'Matériau des murs' },
  { name: 'roof_type', label: 'Toiture' },
  { name: 'terrain_slope', label: 'Pente du terrain' },
  { name: 'site_accessibility', label: 'Accessibilité du chantier' },
]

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
