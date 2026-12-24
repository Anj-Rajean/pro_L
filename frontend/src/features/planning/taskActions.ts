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
      !task.photo_count &&
      !task.depends_on.length &&
      !project.tasks.some((t) => t.depends_on.includes(task.id)) &&
      !project.labor?.some((l) => l.task_id === task.id) &&
      !project.materials.some((m) => m.task_id === task.id),
  }
}
