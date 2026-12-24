import type { AiCatalog } from '../ai/types'
import type { ProjectDetail } from '../business/types'

export type RememberedParameters = Record<string, string | number | null> | undefined

export type TaskParameterInput = {
  id?: string | null
  name: string
  stage_id?: string | null
  target_quantity?: number | null
  unit?: string | null
  planned_workers?: number | null
}

export type BuiltParameters = {
  parameters?: Record<string, unknown>
  reason?: string
}

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replaceAll('œ', 'oe')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function matchCatalogOption(
  options: Record<string, string> | undefined = {},
  name = '',
): string | undefined {
  const matches = Object.entries(options).filter(([, label]) =>
    [label, label.split(/[(/]/)[0] ?? ''].some(
      (part) => !!part.trim() && (' ' + normalize(name) + ' ').includes(' ' + normalize(part) + ' '),
    ),
  )
  return matches.length === 1 ? matches[0]?.[0] : undefined
}

export const modelAvailable = (catalog: AiCatalog | undefined, code: string) =>
  catalog?.models.some((model) => model.code === code && model.available) ?? false

export const cleanUnit = (unit?: string | null) =>
  (unit ?? '')
    .trim()
    .toLowerCase()
    .replace(/m3$/u, 'm³')
    .replace(/m2$/u, 'm²')
    .replace(/^point$/u, 'points')

const numberValue = (value: unknown) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value.replace(',', '.'))
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return undefined
}

export const validWorkers = (value: unknown) => {
  const n = numberValue(value)
  return n != null && Number.isInteger(n) && n >= 1 && n <= 200 ? n : undefined
}

export const validHours = (value: unknown) => {
  const n = numberValue(value)
  return n != null && n >= 1 && n <= 12 && Number.isInteger(n * 2) ? n : undefined
}

export function resolveTaskType(
  catalog: AiCatalog | undefined,
  name: string,
  remembered?: RememberedParameters,
) {
  const matched = matchCatalogOption(catalog?.tasks, name)
  if (matched) return matched
  const saved = remembered?.task_type
  return typeof saved === 'string' && catalog?.tasks[saved] ? saved : undefined
}

export type TaskSuggestionBase = {
  taskType: string
  material: string
  stageCode: string
  unit: string
  unitInput: string
  hasUnit: boolean
  unitMatches: boolean
  workers: number
  hoursPerDay: number
  quantity: number | null
}

export function buildTaskSuggestionBase({
  catalog,
  project,
  task,
  remembered,
}: {
  catalog: AiCatalog
  project: ProjectDetail
  task: TaskParameterInput
  remembered?: RememberedParameters
}): { base: TaskSuggestionBase } | { reason: string } {
  const taskType = resolveTaskType(catalog, task.name, remembered)
  if (!taskType) return { reason: 'Type de tâche non reconnu par le modèle.' }
  const materials = catalog.task_materials[taskType] ?? []
  const savedMaterial =
    typeof remembered?.material_type === 'string' && materials.includes(remembered.material_type)
      ? remembered.material_type
      : undefined
  const material = savedMaterial ?? materials[0]
  if (!material) return { reason: 'Matériau du modèle non renseigné.' }

  const stages = catalog.task_stages[taskType] ?? []
  const stageName = project.stages.find((stage) => stage.id === task.stage_id)?.name
  const matchedStage = matchCatalogOption(catalog.stages, stageName)
  if (matchedStage && !stages.includes(matchedStage))
    return { reason: 'Ce type de tâche n’est pas prévu pour cette étape.' }
  const savedStage =
    typeof remembered?.stage_code === 'string' && stages.includes(remembered.stage_code)
      ? remembered.stage_code
      : undefined
  const stageCode = matchedStage ?? savedStage ?? stages[0]
  if (!stageCode) return { reason: 'Type d’étape non reconnu par le modèle.' }

  const unit = catalog.task_units[taskType]
  if (!unit) return { reason: 'Unité du modèle non renseignée.' }
  const unitInput = task.unit?.trim() ?? ''
  const currentUnit = cleanUnit(unitInput)
  const quantity = numberValue(task.target_quantity) ?? null

  return {
    base: {
      taskType,
      material,
      stageCode,
      unit,
      unitInput,
      hasUnit: !!currentUnit,
      unitMatches: currentUnit === cleanUnit(unit),
      workers: validWorkers(task.planned_workers) ?? validWorkers(remembered?.workers) ?? 6,
      hoursPerDay: validHours(remembered?.hours_per_day) ?? 8,
      quantity,
    },
  }
}

export function buildTaskParameters({
  catalog,
  project,
  task,
  remembered,
}: {
  catalog: AiCatalog
  project: ProjectDetail
  task: TaskParameterInput
  remembered?: RememberedParameters
}): BuiltParameters {
  const built = buildTaskSuggestionBase({ catalog, project, task, remembered })
  if ('reason' in built) return built
  return taskParametersFromBase(built.base)
}

export function validateQuantity(base: TaskSuggestionBase): { quantity: number } | { reason: string } {
  if (base.quantity == null || base.quantity < 0.01)
    return {
      reason: `Renseignez la quantité prévue de la tâche en ${base.unit} pour lancer l’estimation.`,
    }
  if (base.quantity > 1e7) return { reason: 'La quantité dépasse la plage du modèle (10 000 000 maximum).' }
  if (!base.hasUnit)
    return {
      reason: `Renseignez l’unité de la quantité prévue (${base.unit}) pour lancer l’estimation.`,
    }
  if (!base.unitMatches)
    return {
      reason: `La quantité prévue est en ${base.unitInput || 'unité inconnue'} ; le modèle attend des ${base.unit}.`,
    }
  if (base.unit === 'points' && !Number.isInteger(base.quantity))
    return { reason: 'La quantité de points électriques doit être un nombre entier.' }
  return { quantity: base.quantity }
}

export function taskParametersFromBase(base: TaskSuggestionBase): BuiltParameters {
  const checked = validateQuantity(base)
  if ('reason' in checked) return checked
  const { quantity } = checked
  const { taskType, material, stageCode, workers, hoursPerDay } = base
  return {
    parameters: {
      task_type: taskType,
      material_type: material,
      stage_code: stageCode,
      work_quantity: quantity,
      workers,
      hours_per_day: hoursPerDay,
    },
  }
}

const quantityFieldByUnit: Record<string, string> = {
  'm³': 'quantity_m3',
  'm²': 'quantity_m2',
  kg: 'quantity_kg',
  m: 'quantity_m',
  points: 'quantity_point',
}

export function buildStageParameters({
  catalog,
  project,
  stageId,
  stageName,
  startDate,
  region,
  remembered,
}: {
  catalog: AiCatalog
  project: ProjectDetail
  stageId?: string | null
  stageName: string
  startDate?: string
  region?: string | null
  remembered?: RememberedParameters
}): BuiltParameters {
  const savedStage =
    typeof remembered?.stage_code === 'string' && catalog.stages[remembered.stage_code]
      ? remembered.stage_code
      : undefined
  const stageCode = matchCatalogOption(catalog.stages, stageName) ?? savedStage
  if (!stageCode) return { reason: 'Type d’étape non reconnu par le modèle.' }

  const leaves = project.tasks.filter(
    (task) => task.stage_id === stageId && !task.has_children && !task.archive_reason,
  )
  if (!leaves.length) return { reason: 'Étape sans tâche à estimer.' }
  if (leaves.length > 5) return { reason: 'Le modèle ML04 couvre 1 à 5 tâches par étape.' }

  if (!Number.isFinite(project.surface) || project.surface < 20 || project.surface > 3000)
    return { reason: 'Surface bâtie manquante ou hors plage (20 à 3 000 m²).' }
  if (!Number.isInteger(project.levels) || project.levels < 1 || project.levels > 5)
    return { reason: 'Nombre de niveaux manquant ou hors plage (1 à 5).' }

  const projectRegion =
    region?.trim() || (typeof remembered?.region === 'string' ? remembered.region.trim() : '') || ''
  if (!projectRegion) return { reason: 'Région du projet non renseignée.' }
  if (!catalog.regions.includes(projectRegion))
    return { reason: `Région « ${projectRegion} » non prise en charge par le modèle.` }

  const savedBuilding =
    typeof remembered?.building_type === 'string' && catalog.building_types[remembered.building_type]
      ? remembered.building_type
      : undefined
  const buildingType =
    savedBuilding ??
    (catalog.building_types.maison_individuelle
      ? 'maison_individuelle'
      : Object.keys(catalog.building_types)[0])
  if (!buildingType) return { reason: 'Type de bâtiment indisponible pour le modèle.' }

  const totals: Record<string, number> = {
    quantity_m3: 0,
    quantity_m2: 0,
    quantity_kg: 0,
    quantity_m: 0,
    quantity_point: 0,
  }
  for (const leaf of leaves) {
    const field = quantityFieldByUnit[cleanUnit(leaf.unit)]
    const quantity = numberValue(leaf.target_quantity)
    if (field && quantity != null && quantity > 0) totals[field] = (totals[field] ?? 0) + quantity
  }
  for (const key of Object.keys(totals)) totals[key] = Number((totals[key] ?? 0).toFixed(3))

  const start =
    startDate ??
    project.stages.find((s) => s.id === stageId)?.start_date ??
    leaves.flatMap((leaf) => (leaf.start_date ? [leaf.start_date] : [])).sort()[0] ??
    project.start_date
  let startYear: number | null = null
  let startMonth: number | null = null
  if (start && /^\d{4}-\d{2}/.test(start)) {
    const year = Number(start.slice(0, 4))
    const month = Number(start.slice(5, 7))
    if (year >= 2000 && year <= 2035) startYear = year
    if (month >= 1 && month <= 12) startMonth = month
  }
  if (startYear == null) {
    const savedYear = numberValue(remembered?.start_year)
    if (savedYear != null && savedYear >= 2000 && savedYear <= 2035) startYear = savedYear
  }
  if (startMonth == null) {
    const savedMonth = numberValue(remembered?.start_month)
    if (savedMonth != null && savedMonth >= 1 && savedMonth <= 12) startMonth = savedMonth
  }

  return {
    parameters: {
      stage_code: stageCode,
      tasks: leaves.length,
      ...totals,
      surface_m2: project.surface,
      num_floors: project.levels,
      building_type: buildingType,
      region: projectRegion,
      start_year: startYear,
      start_month: startMonth,
    },
  }
}
