import type { ProjectDetail, Task } from '../business/types'

export function hasStarted(task: Pick<Task, 'progress' | 'actual_start_date' | 'status' | 'validated_at'>) {
  return task.progress > 0 || !!task.actual_start_date || task.status !== 'a_faire' || !!task.validated_at
}

export function taskActions(project: ProjectDetail, task: Task) {
  const manage = project.can_manage && !task.archive_reason
  const finished = task.progress >= 100 || task.status === 'terminee'
  const editable = manage && !finished && !task.validated_at
  const tracking = manage && project.status === 'en_cours' && !task.has_children && !task.validated_at
  const pending = editable && !hasStarted(task)
  return {
    editable,
    pending,
    estimate: pending && !task.has_children,
    split: pending || (editable && task.has_children),
    progress: tracking && task.status !== 'bloquee',
    block: tracking && !finished,
    remove:
      pending &&
      !task.active_delay &&
      !task.photo_count &&
      !task.depends_on.length &&
      !project.tasks.some((t) => t.depends_on.includes(task.id)) &&
      !project.labor?.some((l) => l.task_id === task.id) &&
      !project.materials.some((m) => m.task_id === task.id),
  }
}

export function delayEligible(t: Task) {
  return (
    !t.has_children &&
    !t.archive_reason &&
    !t.validated_at &&
    t.duration_days !== 0 &&
    t.progress < 100 &&
    t.status !== 'terminee' &&
    t.status !== 'bloquee'
  )
}

export function delayTargets(tasks: Task[], stageId: string, task: Task) {
  if (!task.has_children) return delayEligible(task) ? [task] : []
  const stage = tasks.filter((t) => t.stage_id === stageId)
  const parents = new Map(stage.map((t) => [t.id, t.parent_id]))
  return stage.filter((t) => {
    if (!delayEligible(t)) return false
    let id = t.parent_id
    while (id) {
      if (id === task.id) return true
      id = parents.get(id) ?? null
    }
    return false
  })
}

export function copyTaskRequest(projectId: string, task: Task) {
  return {
    path: '/projects/' + projectId + '/tasks',
    method: 'POST' as const,
    body: {
      stage_id: task.stage_id,
      parent_id: task.parent_id,
      name: ('Copie · ' + task.name).slice(0, 160),
      description: task.description,
      priority: task.priority,
      duration_days: task.duration_days,
      work_kind: task.work_kind,
      planned_workers: task.planned_workers,
      quote_line_id: task.quote_line_id,
      unit: task.unit,
      target_quantity: task.target_quantity,
    },
  }
}

/** Tâches dont l'avancement peut être saisi : en cours d'abord, puis par date de début. */
export function progressTasks(project: ProjectDetail): Task[] {
  const rank = (t: Task) => (t.progress > 0 && t.progress < 100 ? 0 : 1)
  return project.tasks
    .filter((t) => taskActions(project, t).progress)
    .sort((a, b) => rank(a) - rank(b) || (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999'))
}
