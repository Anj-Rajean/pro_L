import { useState } from 'react'

import { Dialog } from '@/components/ui/Dialog'

import { formatPercent, TASK_STATUS } from '../business/labels'
import { StatusBadge } from '../business/StatusBadge'
import type { ProjectDetail } from '../business/types'
import { progressTasks } from '../planning/taskActions'
import { ProgressDialog } from './TaskDialogs'

/** « Mettre à jour l'avancement » : choix de la tâche, puis saisie, depuis tous les onglets. */
export function ProgressPicker({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  const tasks = progressTasks(project)
  const [picked, setPicked] = useState<string | null>(tasks.length === 1 ? (tasks[0]?.id ?? null) : null)
  const task = project.tasks.find((t) => t.id === picked)
  if (task) return <ProgressDialog editable project={project} task={task} onClose={onClose} />
  const stages = new Map(project.stages.map((s) => [s.id, s.name]))
  return (
    <Dialog open onClose={onClose} title="Mettre à jour l’avancement" description="Choisissez la tâche.">
      <ul className="divide-separator max-h-[60dvh] divide-y overflow-y-auto">
        {tasks.map((t) => (
          <li key={t.id}>
            <button
              type="button"
              className="hover:bg-fill/60 flex min-h-11 w-full flex-wrap items-center justify-between gap-2 px-2 py-3 text-left"
              onClick={() => setPicked(t.id)}
            >
              <span className="min-w-0">
                <span className="text-body block font-semibold break-words">{t.name}</span>
                <span className="text-footnote text-label-2">{stages.get(t.stage_id)}</span>
              </span>
              <span className="flex items-center gap-2 tabular-nums">
                {formatPercent(t.progress)}
                <StatusBadge map={TASK_STATUS} status={t.status} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  )
}
