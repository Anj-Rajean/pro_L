import { useToast } from '@/components/ui/Toast'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import type { Task } from '../business/types'
import { useProjectAction } from '../projects/useProjectAction'
import { isoOf } from './model'

/** Déplace une tâche (`end` absent : durée conservée) ou change sa fin. */
export function useSchedule(projectId: string) {
  const { notify } = useToast()
  const action = useProjectAction<{ task: Task; start: number; end?: number }>(
    projectId,
    ({ task, start, end }) => ({
      path: `/tasks/${task.id}/schedule`,
      method: 'PUT',
      body: { start_date: isoOf(start), end_date: end === undefined ? null : isoOf(end) },
    }),
  )
  return (task: Task, start: number, end?: number, onDone?: () => void) => {
    if (action.isPending) return
    action.mutate(
      { task, start, ...(end === undefined ? {} : { end }) },
      {
        onSuccess: (project) => {
          const moved = project.tasks.find((t) => t.id === task.id)
          if (moved)
            notify(
              `« ${moved.name} » · Avant ${formatDate(task.start_date)} → ${formatDate(task.end_date)}. Après ${formatDate(moved.start_date)} → ${formatDate(moved.end_date)}`,
            )
        },
        onError: (error) => notify(errorMessage(error), 'error'),
        onSettled: () => onDone?.(),
      },
    )
  }
}
