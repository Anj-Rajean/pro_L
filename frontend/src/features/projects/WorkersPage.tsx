import { Navigate } from 'react-router'
import { useAuth } from '@/lib/auth'
import { TaskLabor } from '../planning/TaskLabor'
import { useProjectContext } from './useProjectContext'

export function WorkersPage() {
  const project = useProjectContext()
  const { user } = useAuth()
  if (user?.role_kind === 'CLIENT' || user?.id === project.client.id)
    return <Navigate replace to={'/projets/' + project.id} />
  const tasks = project.tasks.filter(
    (t) => project.labor?.some((l) => l.task_id === t.id) || (!t.has_children && !t.archive_reason),
  )
  return (
    <section className="grid gap-4">
      <h2 className="text-title3 font-semibold">Ouvriers par tâche</h2>
      {!tasks.length && <p>Ajoutez une tâche au planning, puis choisissez ses ouvriers.</p>}
      {tasks.map((task) => (
        <details className="border-separator bg-surface rounded-xl border p-4" key={task.id}>
          <summary className="cursor-pointer font-semibold">
            {task.name} · {project.labor?.filter((l) => l.task_id === task.id).length ?? 0} affectation(s)
          </summary>
          <TaskLabor project={project} task={task} />
        </details>
      ))}
    </section>
  )
}
