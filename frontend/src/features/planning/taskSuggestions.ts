import { formatDate } from '@/lib/format'
import type { AiQuantityResult, AiTaskResult } from '../ai/types'
import { formatNumber } from '../business/labels'
import { isWholeUnit, validateQuantity, type TaskSuggestionBase } from './estimateInputs'

export type SuggestionField = 'duration_days' | 'planned_workers' | 'target_quantity' | 'unit' | 'finish_date'

export type SuggestedValue = {
  value: number | string
  label: string
  detail: string
}

export type TaskAiParameters = {
  task_type: string
  material_type: string
  stage_code: string
  work_quantity: number
  workers: number
  hours_per_day: number
  daily_output?: number
}

export type SuggestionRequestContext = {
  field: Exclude<SuggestionField, 'unit'>
  parameters: TaskAiParameters
  duration: number | null
  workers: number
  hoursPerDay: number
  probeQuantity: number
  start: string | null
}

export type PreparedSuggestion =
  | { field: SuggestionField; immediate: SuggestedValue }
  | { field: SuggestionField; request: SuggestionRequestContext }
  | { field: SuggestionField; reason: string }

const quantityFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 3 })

const workersLabel = (workers: number) => `${workers} ${workers === 1 ? 'ouvrier' : 'ouvriers'}`
const daysLabel = (days: number) => `${formatNumber(days)} ${days === 1 ? 'jour ouvré' : 'jours ouvrés'}`
const formatQuantity = (value: number) => quantityFormat.format(value)

/** Quantité ML07, toujours affichée avec sa fourchette, ou métré affiché avec sa formule. */
export function resolveQuantity(
  result: AiQuantityResult,
  measuredQuantity: number | null,
): SuggestedValue | { reason: string } {
  const text = `${formatQuantity(result.quantity)} ${result.unit}`
  if (measuredQuantity != null && result.quantity < measuredQuantity)
    return {
      reason: `La quantité suggérée (${text}) est inférieure au relevé déjà réalisé (${formatQuantity(measuredQuantity)} ${result.unit}).`,
    }
  return {
    value: result.quantity,
    label: text,
    detail: [
      result.low != null &&
        result.high != null &&
        `Pour tout le bâtiment, entre ${formatQuantity(result.low)} et ${formatQuantity(result.high)} ${result.unit}.`,
      result.formula && `${result.formula}.`,
      ...result.warnings,
    ]
      .filter(Boolean)
      .join(' '),
  }
}

export function prepareTaskSuggestion({
  base,
  field,
  duration,
  start,
}: {
  base: TaskSuggestionBase
  field: SuggestionField
  duration?: number | null
  start?: string | null
}): PreparedSuggestion {
  const durationValue = duration == null || Number.isNaN(duration) ? null : duration

  if (field === 'unit') {
    return {
      field,
      immediate: {
        value: base.unit,
        label: base.unit,
        detail: base.unitMatches ? 'L’unité est déjà la bonne.' : 'L’unité à utiliser pour cette tâche.',
      },
    }
  }

  const checked = validateQuantity(base)
  if (field === 'target_quantity') {
    if (!base.unitMatches) return { field, reason: `Mettez l’unité ${base.unit} pour estimer la quantité.` }
  } else if ('reason' in checked) return { field, reason: checked.reason }

  if ((field === 'target_quantity' || field === 'planned_workers') && (!durationValue || durationValue <= 0))
    return { field, reason: 'Choisissez « Début et durée totale » et indiquez une durée positive.' }
  if (field === 'finish_date' && !start) return { field, reason: 'Indiquez d’abord un début prévu.' }

  // Sans métré, estimer le rendement sur 100 unités pour limiter l’effet de l’arrondi des heures.
  // Avec un rendement saisi, dix jours de travail donnent une durée valable pour toute unité.
  const probeQuantity =
    field === 'target_quantity' && base.dailyOutput != null
      ? Math.max(1, Math.round(base.dailyOutput * 10))
      : 'quantity' in checked
        ? checked.quantity
        : 100
  return {
    field,
    request: {
      field,
      parameters: {
        task_type: base.taskType,
        material_type: base.material,
        stage_code: base.stageCode,
        work_quantity: probeQuantity,
        workers: base.workers,
        hours_per_day: base.hoursPerDay,
        ...(base.dailyOutput != null && { daily_output: base.dailyOutput }),
      },
      duration: durationValue,
      workers: base.workers,
      hoursPerDay: base.hoursPerDay,
      probeQuantity,
      start: field === 'finish_date' ? (start ?? null) : null,
    },
  }
}

export function resolveTaskSuggestion({
  field,
  base,
  context,
  result,
  dates,
  measuredQuantity,
}: {
  field: Exclude<SuggestionField, 'unit'>
  base: TaskSuggestionBase
  context: SuggestionRequestContext
  result: AiTaskResult
  dates?: { start_date: string; end_date: string } | undefined
  measuredQuantity?: number | null
}): SuggestedValue | { reason: string } {
  if (field === 'duration_days') {
    const value = Math.round(result.duration_days * 100) / 100
    if (!Number.isFinite(value) || value <= 0 || value > 1000)
      return { reason: 'Durée estimée trop longue (plus de 1 000 jours ouvrés).' }
    return {
      value,
      label: daysLabel(value),
      detail: `Avec ${workersLabel(context.workers)} à ${formatNumber(context.hoursPerDay)} h/jour (${formatNumber(result.labour_hours)} h de travail).`,
    }
  }

  if (field === 'planned_workers') {
    if (context.duration == null) return { reason: 'Durée prévue manquante.' }
    const needed = result.labour_hours / (context.duration * context.hoursPerDay)
    if (!Number.isFinite(needed) || needed <= 0) return { reason: 'Rien à proposer avec ces valeurs.' }
    const value = Math.max(1, Math.ceil(needed - 1e-9))
    if (value > 500) return { reason: 'Il faudrait plus de 500 ouvriers.' }
    return {
      value,
      label: workersLabel(value),
      detail: `Pour tenir ${daysLabel(context.duration)} (${formatNumber(result.labour_hours)} h de travail).`,
    }
  }

  if (field === 'target_quantity') {
    if (context.duration == null) return { reason: 'Durée prévue manquante.' }
    const perUnit = result.labour_hours / context.probeQuantity
    if (!Number.isFinite(perUnit) || perUnit <= 0) return { reason: 'Rien à proposer avec ces valeurs.' }
    let value = (context.duration * context.workers * context.hoursPerDay) / perUnit
    if (!Number.isFinite(value) || value <= 0) return { reason: 'Rien à proposer avec ces valeurs.' }
    if (isWholeUnit(base.unit)) {
      value = Math.max(1, Math.round(value))
    } else {
      value = Math.round(value * 1000) / 1000
      if (value < 0.001) value = 0.001
    }
    if (value > 1e10) return { reason: 'Quantité suggérée trop élevée.' }
    if (measuredQuantity != null && value < measuredQuantity)
      return {
        reason: `La quantité suggérée (${formatQuantity(value)} ${base.unit}) est inférieure au relevé déjà réalisé (${formatQuantity(measuredQuantity)} ${base.unit}).`,
      }
    return {
      value,
      label: `${formatQuantity(value)} ${base.unit}`,
      detail: `Capacité indicative sur ${daysLabel(context.duration)} avec ${workersLabel(context.workers)}.`,
    }
  }

  if (!dates) return { reason: 'Aperçu du calendrier indisponible.' }
  if (!context.start) return { reason: 'Indiquez d’abord un début prévu.' }
  const shifted = dates.start_date !== context.start
  return {
    value: dates.end_date,
    label: formatDate(dates.end_date),
    detail: `Fin estimée pour ${daysLabel(result.duration_days)}${shifted ? ` (début reporté au ${formatDate(dates.start_date)})` : ''}.`,
  }
}
