import type { ProjectDetail, Task } from '../business/types'
import type { Options, Scenario } from './OptimizationDialog'

/** Les besoins des tâches permettent de suggérer un effectif, jamais de garantir sa disponibilité. */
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
  const previous = source ?? applied ?? history[0]
  const initial = previous?.parameters
  const known = source?.parameters.capacity ?? project.workforce_capacity ?? applied?.parameters.capacity
  const estimated = project.predictions.find((p) => p.status === 'validee' && p.resources.workers)?.resources
    .workers
  const minimum = Math.max(
    0,
    ...leaves.filter((t) => t.duration_days !== 0).map((t) => t.planned_workers ?? 0),
  )
  const capacity = known ?? initial?.capacity ?? estimated ?? minimum
  const capacityHint = known
    ? source
      ? 'Scénario sélectionné'
      : 'Effectif du chantier'
    : initial?.capacity
      ? 'Dernière simulation, à confirmer'
      : estimated
        ? 'Estimation validée, à confirmer'
        : minimum
          ? 'Besoin maximal d’une tâche. Confirmez l’effectif disponible.'
          : 'Indiquez l’effectif disponible.'
  const deadline = initial?.deadline && initial.deadline >= day ? initial.deadline : ''
  const target = [project.contract_end_date, project.planned_end_date, project.baseline_end_date].find(
    (d) => d && d >= day,
  )
  const locked = initial?.locked ?? []
  const prerequisites = new Set(tasks.flatMap((t) => t.depends_on))
  const byId = new Map(movable.map((t) => [t.id, t]))
  const incidents: Options['incidents'] = []
  const previousSignals = new Map(previous?.snapshot.tasks.map((t) => [t.id, t.active_delay?.id]))
  for (const item of initial?.incidents ?? []) {
    const task = byId.get(item.task_id)
    const oldSignal = previousSignals.get(item.task_id)
    if (!task || item.available_on < day || (oldSignal && oldSignal !== task.active_delay?.id)) continue
    const material = project.materials.find(
      (m) => m.id === item.material_id && (!m.task_id || m.task_id === item.task_id),
    )
    const active = task.active_delay
    if (active && !oldSignal) continue
    incidents.push({
      ...item,
      material_id: material?.id ?? null,
      ...(active && !source
        ? {
            reason: active.reason,
            available_on:
              active.available_on && active.available_on >= day ? active.available_on : item.available_on,
          }
        : {}),
    })
  }
  function incidentFor(task: Task | undefined): Options['incidents'][number] {
    const active = task?.active_delay
    const prior =
      active &&
      history.find(
        (s) =>
          s.snapshot.tasks.some((t) => t.id === task.id && t.active_delay?.id === active.id) &&
          s.parameters.incidents.some((i) => i.task_id === task.id && i.available_on >= day),
      )
    const item = prior?.parameters.incidents.find((i) => i.task_id === task?.id && i.available_on >= day)
    const material = project.materials.find(
      (m) => m.id === item?.material_id && (!m.task_id || m.task_id === task?.id),
    )
    return {
      task_id: task?.id ?? '',
      material_id: material?.id ?? null,
      available_on:
        active?.available_on && active.available_on >= day ? active.available_on : (item?.available_on ?? ''),
      reason: active?.reason ?? '',
    }
  }
  for (const task of movable) {
    if (task.active_delay && !incidents.some((i) => i.task_id === task.id)) incidents.push(incidentFor(task))
  }
  const values = {
    objective: initial?.objective ?? 'duration',
    capacity: capacity ? String(capacity) : '',
    deadline: deadline || target || '',
    enforceDeadline: !!deadline && (!!source || !!applied),
    daily_cost: String(initial?.daily_cost || ''),
    mobilization_cost: String(initial?.mobilization_cost || ''),
    alternatives: '',
    incidents,
    shortages: initial?.shortages.filter((a) => a.end >= day) ?? [],
    tasks: tasks.map((t) => ({
      locked:
        locked.includes(t.id) &&
        !!t.start_date &&
        !!t.end_date &&
        t.status !== 'bloquee' &&
        t.progress < 100 &&
        !t.validated_at,
      delay: prerequisites.has(t.id) ? String(initial?.delays[t.id] ?? '') : '',
    })),
  }
  return {
    tasks,
    movable,
    values,
    capacityHint,
    previous,
    incidentFor,
    blocked: leaves.filter((t) => t.status === 'bloquee'),
  }
}
