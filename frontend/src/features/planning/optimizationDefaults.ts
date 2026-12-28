import type { ProjectDetail } from '../business/types'
import type { Scenario } from './OptimizationDialog'

/** Rassemble ce que le projet et le suivi savent déjà, pour ne demander que le reste. */
export function optimizationDefaults(
  project: ProjectDetail,
  history: Scenario[],
  source: Scenario | undefined,
  day: string,
) {
  const tasks = project.tasks.filter((t) => !t.archive_reason)
  const parents = new Set(tasks.map((t) => t.parent_id))
  const leaves = tasks.filter(
    (t) => !parents.has(t.id) && t.progress < 100 && !t.validated_at && t.status !== 'terminee',
  )
  const movable = leaves.filter((t) => t.status !== 'bloquee')
  const applied = history
    .filter((s) => s.applied_at)
    .sort((a, b) => Date.parse(b.applied_at ?? '') - Date.parse(a.applied_at ?? ''))[0]
  const initial = (source ?? applied ?? history[0])?.parameters
  const knownCapacity = source?.parameters.capacity ?? project.workforce_capacity
  const estimated = project.predictions.find((p) => p.status === 'validee' && p.resources.workers)?.resources
    .workers
  // Le besoin des tâches suggère un effectif, il ne garantit jamais sa disponibilité.
  const minimum = Math.max(
    0,
    ...leaves.filter((t) => t.duration_days !== 0).map((t) => t.planned_workers ?? 0),
  )
  const capacity = knownCapacity ?? initial?.capacity ?? estimated ?? minimum
  const capacityHint = knownCapacity
    ? undefined
    : initial?.capacity
      ? 'Repris du dernier calcul, à confirmer'
      : estimated
        ? 'Estimation validée, à confirmer'
        : minimum
          ? 'Le plus grand besoin d’une tâche. Mettez votre nombre.'
          : undefined
  const delays = movable.flatMap((task) => {
    const active = task.active_delay
    if (!active) return []
    // Une date déjà donnée pour ce même signalement n’est pas redemandée.
    const prior = history
      .filter((s) => s.snapshot.tasks.some((t) => t.id === task.id && t.active_delay?.id === active.id))
      .flatMap((s) => s.parameters.incidents)
      .find((i) => i.task_id === task.id && i.available_on >= day)
    return [
      {
        task_id: task.id,
        name: task.name,
        reason: active.reason,
        available_on:
          active.available_on && active.available_on >= day
            ? active.available_on
            : (prior?.available_on ?? ''),
      },
    ]
  })
  return {
    blocked: leaves.filter((t) => t.status === 'bloquee'),
    delays,
    knownCapacity,
    capacityHint,
    values: {
      objective: initial?.objective ?? ('duration' as const),
      capacity: capacity ? String(capacity) : '',
      daily_cost: String(initial?.daily_cost || ''),
      mobilization_cost: String(initial?.mobilization_cost || ''),
      resumes: delays.map(() => ''),
    },
  }
}
