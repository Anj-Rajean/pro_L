import { Navigate } from 'react-router'
import { SettingsSection } from '@/components/ui/Settings'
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
  const workers = (id: string) => {
    const count = project.labor?.filter((l) => l.task_id === id).length ?? 0
    return count ? `${count} ouvrier${count > 1 ? 's' : ''}` : 'Personne'
  }
  return (
    <SettingsSection flat title="Ouvriers par tâche">
      {!tasks.length && (
        <p className="text-body text-label-2 py-5">
          Ajoutez une tâche au planning, puis choisissez ses ouvriers.
        </p>
      )}
      {tasks.map((task) => (
        <details className="border-separator border-b" key={task.id}>
          <summary className="text-body hover:text-accent flex min-h-12 cursor-pointer items-center justify-between gap-4 py-3">
            <span className="min-w-0 font-medium wrap-anywhere">{task.name}</span>
            <span className="text-footnote text-label-2 shrink-0">{workers(task.id)}</span>
          </summary>
          <div className="pb-5">
            <TaskLabor project={project} task={task} />
          </div>
        </details>
      ))}
    </SettingsSection>
  )
}
