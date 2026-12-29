import type { AiCatalog, AiMeasure, AiQuantityInput } from '../ai/types'
import type { ProjectDetail } from '../business/types'

export type RememberedParameters = Record<string, string | number | null> | undefined

export type TaskParameterInput = {
  id?: string | null
  name: string
  stage_id?: string | null
  target_quantity?: number | null
  unit?: string | null
  planned_workers?: number | null
  /** Rendement saisi ; null : l’ingénieur est revenu au modèle ; absent : dernière saisie. */
  daily_output?: number | null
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
    .replace(/^(u|unit[ée])$/u, 'unités')

/** Unités qui se comptent : le modèle attend un nombre entier. */
export const isWholeUnit = (unit: string) => unit === 'points' || unit === 'unités'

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
  /** Quantité faite par jour par toute l’équipe ; remplace les heures de ML05. */
  dailyOutput: number | null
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
  if (!taskType) return { reason: 'Ce type de tâche ne peut pas être estimé.' }
  const materials = catalog.task_materials[taskType] ?? []
  const savedMaterial =
    typeof remembered?.material_type === 'string' && materials.includes(remembered.material_type)
      ? remembered.material_type
      : undefined
  // « Pose des lavabos » désigne le lavabo, pas le premier appareil de la liste.
  const words = normalize(task.name).split(' ')
  const namedMaterial = materials.find((item) =>
    normalize(item)
      .split(' ')
      .every((word) => words.includes(word) || words.includes(word + 's')),
  )
  const material = namedMaterial ?? savedMaterial ?? materials[0]
  if (!material) return { reason: 'Choisissez le matériau.' }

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
  if (!stageCode) return { reason: 'Ce type d’étape ne peut pas être estimé.' }

  const unit = catalog.task_units[taskType]
  if (!unit) return { reason: 'Indiquez l’unité.' }
  const unitInput = task.unit?.trim() ?? ''
  const currentUnit = cleanUnit(unitInput)
  const quantity = numberValue(task.target_quantity) ?? null
  const workers = validWorkers(task.planned_workers) ?? validWorkers(remembered?.workers) ?? 6
  // Un rendement vaut pour une équipe et un type de travaux : ailleurs, il est oublié.
  const savedOutput =
    remembered?.task_type === taskType && remembered.workers === workers
      ? numberValue(remembered.daily_output)
      : undefined

  return {
    base: {
      taskType,
      material,
      stageCode,
      unit,
      unitInput,
      hasUnit: !!currentUnit,
      unitMatches: currentUnit === cleanUnit(unit),
      workers,
      hoursPerDay: validHours(remembered?.hours_per_day) ?? 8,
      quantity,
      dailyOutput: task.daily_output !== undefined ? task.daily_output : (savedOutput ?? null),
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
      reason: `Indiquez la quantité prévue en ${base.unit}.`,
    }
  if (base.quantity > 1e7) return { reason: 'Quantité trop grande (10 000 000 au maximum).' }
  if (!base.hasUnit)
    return {
      reason: `Indiquez l’unité de la quantité (${base.unit}).`,
    }
  if (!base.unitMatches)
    return {
      reason: `La quantité prévue est en ${base.unitInput || 'unité inconnue'} ; le modèle attend des ${base.unit}.`,
    }
  if (base.unit === 'points' && !Number.isInteger(base.quantity))
    return { reason: 'Les points électriques se comptent en nombre entier.' }
  if (isWholeUnit(base.unit) && !Number.isInteger(base.quantity))
    return { reason: 'Les appareils se comptent en nombre entier.' }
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
      ...(base.dailyOutput != null && { daily_output: base.dailyOutput }),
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
  if (!stageCode) return { reason: 'Ce type d’étape ne peut pas être estimé.' }

  const leaves = project.tasks.filter(
    (task) => task.stage_id === stageId && !task.has_children && !task.archive_reason,
  )
  if (!leaves.length) return { reason: 'Cette étape n’a pas de tâche à estimer.' }
  if (leaves.length > 5) return { reason: 'Le modèle ML04 couvre 1 à 5 tâches par étape.' }

  if (!Number.isFinite(project.surface) || project.surface < 20 || project.surface > 3000)
    return { reason: 'Surface bâtie manquante ou hors plage (20 à 3 000 m²).' }
  if (!Number.isInteger(project.levels) || project.levels < 1 || project.levels > 5)
    return { reason: 'Nombre de niveaux manquant ou hors plage (1 à 5).' }

  const projectRegion =
    region?.trim() || (typeof remembered?.region === 'string' ? remembered.region.trim() : '') || ''
  if (!projectRegion) return { reason: 'Région du projet non renseignée.' }
  if (!catalog.regions.includes(projectRegion))
    return { reason: `La région « ${projectRegion} » ne peut pas être estimée.` }

  const savedBuilding =
    typeof remembered?.building_type === 'string' && catalog.building_types[remembered.building_type]
      ? remembered.building_type
      : undefined
  const buildingType =
    savedBuilding ??
    (catalog.building_types.maison_individuelle
      ? 'maison_individuelle'
      : Object.keys(catalog.building_types)[0])
  if (!buildingType) return { reason: 'Ce type de bâtiment ne peut pas être estimé.' }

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
  // Effectif moyen, pondéré par la durée ; il manque si une tâche n’a pas le sien.
  const manDays = leaves.reduce((sum, t) => sum + (t.planned_workers ?? NaN) * (t.duration_days ?? NaN), 0)
  const taskDays = leaves.reduce((sum, t) => sum + (t.duration_days ?? NaN), 0)
  const workers = Math.round((manDays / taskDays) * 10) / 10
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
      ...(workers >= 1 && workers <= 500 && { average_workers: workers }),
      // Un délai long annonce des étapes plus longues ; l’échéance vient du contrat, pas du planning.
      ...(project.start_date &&
        project.contract_end_date &&
        project.contract_end_date > project.start_date && {
          site_start: project.start_date,
          site_end: project.contract_end_date,
        }),
    },
  }
}

/** Mesures du plan utiles à la tâche ; la surface connue du projet est préremplie. */
export function planMeasures(
  catalog: AiCatalog | undefined,
  base: TaskSuggestionBase,
  project: Pick<ProjectDetail, 'surface' | 'levels'>,
): (AiMeasure & { initial: number | null })[] {
  const all = catalog?.task_measurements
  const list = all?.[`${base.stageCode}-${base.taskType}`] ?? all?.[base.taskType] ?? []
  const surface = project.surface > 0 ? project.surface : null
  const known = {
    surface,
    footprint: surface && project.levels > 0 ? Math.round((surface / project.levels) * 100) / 100 : null,
  }
  return list.map((measure) => ({
    ...measure,
    initial: measure.default ?? (measure.known ? known[measure.known] : null),
  }))
}

export type QuantitySource = {
  surface: number
  levels: number | null
  /** Écart habituel de l’estimation, en % ; null : trop peu de devis pour le mesurer. */
  gap: number | null
  inputs: (AiQuantityInput & { initial: number | null })[]
}

/** Ce que ML07 utilise pour cette tâche ; les quantités déjà prévues dans le projet sont reprises. */
export function quantitySource(
  catalog: AiCatalog | undefined,
  base: TaskSuggestionBase,
  project: ProjectDetail,
): QuantitySource | null {
  if (!catalog || !modelAvailable(catalog, 'ML07') || !(project.surface >= 20)) return null
  const known = catalog.task_quantities[`${base.stageCode}-${base.taskType}`]
  if (!known) return null
  const planned: Record<string, number> = {}
  if (known.inputs.some((input) => input.tasks.length))
    for (const task of project.tasks) {
      if (task.has_children || task.archive_reason) continue
      const built = buildTaskSuggestionBase({ catalog, project, task })
      if ('reason' in built || !built.base.unitMatches || !built.base.quantity) continue
      const key = `${built.base.stageCode}-${built.base.taskType}`
      planned[key] = (planned[key] ?? 0) + built.base.quantity
    }
  return {
    surface: project.surface,
    levels: project.levels >= 1 && project.levels <= 5 ? project.levels : null,
    gap: known.gap_percent,
    inputs: known.inputs.map((input) => {
      const total = input.tasks.reduce((sum, key) => sum + (planned[key] ?? Number.NaN), 0)
      return { ...input, initial: total > 0 ? Math.round(total * 100) / 100 : null }
    }),
  }
}
