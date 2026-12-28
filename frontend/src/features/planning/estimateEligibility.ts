import { useAiCatalog } from '../ai/queries'
import type { ProjectDetail, Stage, Task } from '../business/types'
import {
  buildStageParameters,
  buildTaskSuggestionBase,
  taskParametersFromBase,
  modelAvailable,
  resolveTaskType,
} from './estimateInputs'
import { hasStarted } from './taskActions'
import { useEstimateAccess, useEstimates } from './useEstimates'

export { matchCatalogOption, modelAvailable } from './estimateInputs'

export type EstimateTarget = { kind: 'task' | 'stage'; id: string }
export interface EstimateEligibility {
  enabled: boolean
  reason?: string
}
export type TaskEligibilityInput = Pick<
  Task,
  | 'name'
  | 'stage_id'
  | 'target_quantity'
  | 'unit'
  | 'planned_workers'
  | 'has_children'
  | 'archive_reason'
  | 'validated_at'
  | 'progress'
  | 'status'
  | 'actual_start_date'
  | 'duration_days'
  | 'work_kind'
> & { id?: string; daily_output?: number | null }

/** Disponibilité d’une estimation selon les droits, les modèles et l’état de la cible. */
export function useEstimateEligibility(project: ProjectDetail) {
  const access = useEstimateAccess(project)
  const catalog = useAiCatalog()
  const history = useEstimates(project.id, access.writable)
  const canCreate = access.writable
  const blocked = !canCreate
    ? 'Seul l’ingénieur responsable peut estimer.'
    : catalog.isPending
      ? 'Un instant…'
      : catalog.isError
        ? 'L’estimation ne répond pas. Réessayez plus tard.'
        : null

  const taskEligibility = (task: TaskEligibilityInput) => {
    if (!canCreate) return { enabled: false, reason: blocked ?? undefined }
    if (task.has_children) return { enabled: false, reason: 'Estimez plutôt ses sous-tâches.' }
    if (task.archive_reason) return { enabled: false, reason: 'Tâche archivée.' }
    if (task.validated_at || task.progress >= 100 || task.status === 'terminee')
      return { enabled: false, reason: 'Cette tâche est terminée.' }
    if (hasStarted(task)) return { enabled: false, reason: 'Cette tâche a déjà commencé.' }
    if (task.work_kind && task.work_kind !== 'work')
      return { enabled: false, reason: 'Seules les tâches de travaux s’estiment.' }
    if (task.duration_days === 0) return { enabled: false, reason: 'Un jalon n’a pas de durée à estimer.' }
    if (blocked) return { enabled: false, reason: blocked }
    const data = catalog.data
    if (!data) return { enabled: false, reason: 'L’estimation ne répond pas. Réessayez plus tard.' }
    if (!modelAvailable(data, 'ML05')) return { enabled: false, reason: 'Modèle ML05 indisponible.' }
    const remembered = task.id
      ? history.data?.find((estimate) => estimate.kind === 'task' && estimate.task_id === task.id)?.parameters
      : undefined
    const type = resolveTaskType(data, task.name, remembered)
    if (type && data.ml06_tasks.includes(type) && !modelAvailable(data, 'ML06'))
      return { enabled: false, reason: 'Modèle ML06 indisponible pour les matériaux de cette tâche.' }
    const built = buildTaskSuggestionBase({ catalog: data, project, task, remembered })
    if ('reason' in built) return { enabled: false, reason: built.reason }
    const { base } = built
    const { parameters, reason } = taskParametersFromBase(base)
    return { enabled: !!parameters, reason, base }
  }

  const stageEligibility = (
    stage: Pick<Stage, 'id' | 'name'> | null,
    region?: string | null,
  ): EstimateEligibility => {
    if (!canCreate) return { enabled: false, reason: blocked ?? undefined }
    const leaves = stage
      ? project.tasks.filter(
          (task) => task.stage_id === stage.id && !task.has_children && !task.archive_reason,
        )
      : []
    if (!leaves.length) return { enabled: false, reason: 'Cette étape n’a pas de tâche à estimer.' }
    if (leaves.length > 5) return { enabled: false, reason: 'Le modèle ML04 couvre 1 à 5 tâches par étape.' }
    if (blocked) return { enabled: false, reason: blocked }
    const data = catalog.data
    if (!data) return { enabled: false, reason: 'L’estimation ne répond pas. Réessayez plus tard.' }
    if (!modelAvailable(data, 'ML04')) return { enabled: false, reason: 'Modèle ML04 indisponible.' }
    const remembered = stage
      ? history.data?.find((estimate) => estimate.kind === 'stage' && estimate.stage_id === stage.id)
          ?.parameters
      : undefined
    const name = stage?.name ?? project.stages.find((item) => item.id === stage?.id)?.name ?? ''
    const built = buildStageParameters({
      catalog: data,
      project,
      stageId: stage?.id,
      stageName: name,
      region,
      remembered,
    })
    if (!built.parameters) return { enabled: false, reason: built.reason }
    return { enabled: true }
  }

  return { canCreate, task: taskEligibility, stage: stageEligibility }
}
