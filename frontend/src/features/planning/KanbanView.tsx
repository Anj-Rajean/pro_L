import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Checkbox } from '@/components/ui/Checkbox'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/cn'

import { formatPercent, PRIORITY, TASK_STATUS } from '../business/labels'
import { ProgressBar, StatusBadge } from '../business/StatusBadge'
import type { Task } from '../business/types'
import type { PlanningAction } from '../projects/PlanningDialogs'
import { shortDay, type ViewProps } from './model'

const COLUMNS = ['a_faire', 'en_cours', 'bloquee', 'terminee'] as const
type Column = (typeof COLUMNS)[number]

/** Le statut découle de l'avancement : déposer une carte ouvre la saisie correspondante. */
function dropAction(task: Task, column: Column): PlanningAction {
  if (
    column === 'bloquee' ||
    (task.status === 'bloquee' && column === (task.progress > 0 ? 'en_cours' : 'a_faire'))
  )
    return { kind: 'block', task }
  // Vers « En cours » sans avancement partiel connu : l'ingénieur saisit la valeur constatée.
  const partial = task.progress > 0 && task.progress < 100 ? task.progress : null
  const value = column === 'terminee' ? 100 : column === 'a_faire' ? 0 : partial
  return { kind: 'progress', task, value }
}

export function KanbanView({ project, rows, onOpen, onAction }: ViewProps) {
  const { notify } = useToast()
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<Column | null>(null)
  const canMove = project.can_manage && project.status === 'en_cours'
  const [archives, setArchives] = useState(false)
  const units = rows.filter((r) => r.unit)
  const archived = units.filter((r) => r.task.archive_reason).length
  const leaves = units.filter((r) => archives || !r.task.archive_reason)
  const drop = (column: Column) => {
    const task = leaves.find((r) => r.task.id === dragging)?.task
    setDragging(null)
    setOver(null)
    if (
      !canMove ||
      !task ||
      task.has_children ||
      task.archive_reason ||
      task.validated_at ||
      task.status === column
    )
      return
    if (task.status === 'bloquee') return onAction({ kind: 'block', task })
    if (task.status === 'terminee' && column === 'bloquee')
      return notify('Une tâche terminée ne peut pas être bloquée.', 'error')
    onAction(dropAction(task, column))
  }
  return (
    <div className="flex flex-col gap-3">
      {project.can_manage ? (
        <p className="text-footnote text-label-2">
          {canMove
            ? 'Glissez une carte vers une autre colonne, ou ouvrez-la pour saisir son avancement.'
            : 'Les cartes se déplacent pendant les travaux (projet en cours).'}
        </p>
      ) : null}
      {archived > 0 && (
        <Checkbox
          label={`Afficher les tâches archivées (${archived})`}
          checked={archives}
          onChange={(e) => setArchives(e.target.checked)}
        />
      )}
      <div className="flex snap-x gap-4 overflow-x-auto pb-2 lg:grid lg:grid-cols-4">
        {COLUMNS.map((column) => {
          const own = leaves
            .filter((r) => r.task.status === column)
            .sort((a, b) => (a.start ?? Infinity) - (b.start ?? Infinity))
          const title = TASK_STATUS[column]?.label ?? column
          return (
            <section
              key={column}
              aria-label={`${title}, ${own.length} tâche(s)`}
              onDragOver={(e) => {
                if (!dragging) return
                e.preventDefault()
                setOver(column)
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null)
              }}
              onDrop={(e) => {
                e.preventDefault()
                drop(column)
              }}
              className={cn(
                'bg-fill/60 rounded-card flex w-[17rem] shrink-0 snap-start flex-col gap-3 p-3 lg:w-auto',
                over === column && 'ring-accent ring-2',
              )}
            >
              <h2 className="text-body flex items-center justify-between px-1 font-semibold">
                {title} <span className="text-label-2 font-normal tabular-nums">{own.length}</span>
              </h2>
              <ul className="-m-1 flex max-h-[65dvh] flex-col gap-2 overflow-y-auto p-1">
                {own.map(({ task, stage, isCritical, end }) => (
                  <li key={task.id}>
                    <button
                      type="button"
                      draggable={canMove && !task.has_children && !task.archive_reason && !task.validated_at}
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/plain', task.name)
                        e.dataTransfer.effectAllowed = 'move'
                        setDragging(task.id)
                      }}
                      onDragEnd={() => {
                        setDragging(null)
                        setOver(null)
                      }}
                      onClick={() => onOpen(task)}
                      className={cn(
                        'bg-surface border-separator rounded-control shadow-card flex w-full flex-col gap-2 border p-3 text-left',
                        canMove &&
                          !task.has_children &&
                          !task.archive_reason &&
                          !task.validated_at &&
                          'cursor-grab',
                        dragging === task.id && 'opacity-50',
                      )}
                    >
                      <span className="text-caption text-label-2">{stage.name}</span>
                      <span className="text-body font-semibold">{task.name}</span>
                      <span className="flex items-center gap-2">
                        <ProgressBar value={task.progress} label={`Avancement de ${task.name}`} />
                        <span className="text-caption shrink-0 whitespace-nowrap tabular-nums">
                          {formatPercent(task.progress)}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-1.5">
                        {end !== null ? (
                          <span
                            className={cn(
                              'text-caption inline-flex items-center gap-1',
                              task.is_late ? 'text-danger font-semibold' : 'text-label-2',
                            )}
                          >
                            {task.is_late ? <AlertTriangle className="size-3.5" aria-hidden="true" /> : null}
                            {task.is_late ? 'Échéance dépassée, fin ' : 'Fin '}
                            {shortDay(end)}
                          </span>
                        ) : null}
                        {isCritical ? <Badge tone="warning">Critique</Badge> : null}
                        {task.archive_reason ? <Badge>Archivée</Badge> : null}
                        {task.priority !== 'normale' ? (
                          <StatusBadge map={PRIORITY} status={task.priority} />
                        ) : null}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              {own.length ? null : <p className="text-footnote text-label-2 px-1">Aucune tâche.</p>}
            </section>
          )
        })}
      </div>
    </div>
  )
}
