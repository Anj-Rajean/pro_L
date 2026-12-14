import { ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'

import { formatNumber, formatPercent, PRIORITY, TASK_STATUS } from '../business/labels'
import { StatusBadge } from '../business/StatusBadge'
import { shortDay, type Row, type ViewProps } from './model'

const HEAD = 'px-3 py-2 font-medium whitespace-nowrap'
const CELL = 'px-3 py-2 whitespace-nowrap'

export function TableView({ project, rows, onOpen, onAction }: ViewProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) =>
    setClosed((current) => {
      const next = new Set(current)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const parents = new Map(project.tasks.map((t) => [t.id, t.parent_id]))
  const hidden = (row: Row) => {
    let id = row.task.parent_id
    while (id) {
      if (closed.has(id)) return true
      id = parents.get(id) ?? null
    }
    return false
  }
  const expander = (id: string, name: string) => (
    <button
      type="button"
      aria-expanded={!closed.has(id)}
      aria-label={`${closed.has(id) ? 'Développer' : 'Réduire'} ${name}`}
      onClick={() => toggle(id)}
      className="hover:bg-fill flex size-8 shrink-0 items-center justify-center rounded-full max-md:size-11"
    >
      <ChevronDown
        className={cn('size-4 transition-transform', closed.has(id) && '-rotate-90')}
        aria-hidden="true"
      />
    </button>
  )
  const manage = project.can_manage
  const filtered = rows.length < project.tasks.length
  // Sans filtre, une étape vide reste visible pour y ajouter des tâches.
  const stages = project.stages.filter((s) => !filtered || rows.some((r) => r.stage.id === s.id))
  return (
    <div className="rounded-card border-separator bg-surface shadow-card overflow-x-auto border">
      <table className="text-body w-full">
        <caption className="sr-only">Planning par étape, tâche et sous-tâche</caption>
        <thead className="text-footnote text-label-2 border-separator border-b text-left">
          <tr>
            <th className={HEAD}>Étape ou tâche</th>
            <th className={HEAD}>Statut</th>
            <th className={HEAD}>Priorité</th>
            <th className={HEAD}>Début</th>
            <th className={HEAD}>Fin</th>
            <th className={cn(HEAD, 'text-right')}>Durée</th>
            <th className={cn(HEAD, 'text-right')}>Marge</th>
            <th className={cn(HEAD, 'text-right')}>Avancement</th>
          </tr>
        </thead>
        {stages.map((stage) => {
          const own = rows.filter((r) => r.stage.id === stage.id)
          const starts = own.flatMap((r) => r.start ?? [])
          const ends = own.flatMap((r) => r.end ?? [])
          return (
            <tbody key={stage.id} className="border-separator border-b last:border-0">
              <tr className="bg-fill/50">
                <th scope="rowgroup" colSpan={3} className="px-2 py-1.5 text-left">
                  <div className="flex items-center gap-1">
                    {expander(stage.id, stage.name)}
                    <span className="font-semibold">
                      {stage.position}. {stage.name}
                    </span>
                    {manage ? (
                      <span className="ml-2 flex">
                        <Button
                          size="sm"
                          variant="plain"
                          aria-label={`Estimer l’étape ${stage.name}`}
                          onClick={() =>
                            onAction({ kind: 'estimate', target: { kind: 'stage', id: stage.id } })
                          }
                        >
                          Estimer
                        </Button>
                        <Button
                          size="sm"
                          variant="plain"
                          aria-label={`Ajouter une tâche à ${stage.name}`}
                          icon={<Plus className="size-4" aria-hidden="true" />}
                          onClick={() =>
                            onAction({ kind: 'task', state: { mode: 'create', stage, parent: null } })
                          }
                        />
                        <Button
                          size="sm"
                          variant="plain"
                          aria-label={`Modifier l’étape ${stage.name}`}
                          icon={<Pencil className="size-4" aria-hidden="true" />}
                          onClick={() => onAction({ kind: 'stage', stage })}
                        />
                        <Button
                          size="sm"
                          variant="destructive-plain"
                          aria-label={`Supprimer l’étape ${stage.name}`}
                          icon={<Trash2 className="size-4" aria-hidden="true" />}
                          onClick={() => onAction({ kind: 'delete-stage', stage })}
                        />
                      </span>
                    ) : null}
                  </div>
                </th>
                <td className={CELL}>{starts.length ? shortDay(Math.min(...starts)) : '—'}</td>
                <td className={CELL}>{ends.length ? shortDay(Math.max(...ends)) : '—'}</td>
                <td colSpan={2} />
                <td className={cn(CELL, 'text-right font-semibold tabular-nums')}>
                  {formatPercent(stage.progress)}
                </td>
              </tr>
              {closed.has(stage.id)
                ? null
                : own
                    .filter((r) => !hidden(r))
                    .map((row) => {
                      const { task } = row
                      return (
                        <tr key={task.id} className="border-separator hover:bg-fill/40 border-t">
                          <th scope="row" className="min-w-56 px-2 py-1 text-left font-normal">
                            <div
                              className="flex items-center gap-1"
                              style={{ paddingLeft: `${(row.depth + 1) * 1.25}rem` }}
                            >
                              {task.has_children ? expander(task.id, task.name) : null}
                              <button
                                type="button"
                                onClick={() => onOpen(task)}
                                className="min-h-9 text-left font-medium hover:underline max-md:min-h-11"
                              >
                                {task.name}
                              </button>
                              {row.isCritical ? <Badge tone="danger">Critique</Badge> : null}
                            </div>
                          </th>
                          <td className={CELL}>
                            <StatusBadge map={TASK_STATUS} status={task.status} />
                          </td>
                          <td className={CELL}>
                            <StatusBadge map={PRIORITY} status={task.priority} />
                          </td>
                          <td className={CELL}>{row.start === null ? '—' : shortDay(row.start)}</td>
                          <td className={cn(CELL, task.is_late && 'text-danger font-semibold')}>
                            {row.end === null ? '—' : shortDay(row.end)}
                            {task.is_late ? <span className="sr-only"> (en retard)</span> : null}
                          </td>
                          <td className={cn(CELL, 'text-right tabular-nums')}>
                            {task.has_children || task.duration_days === null
                              ? '—'
                              : row.milestone
                                ? 'Jalon'
                                : `${formatNumber(task.duration_days)} j`}
                          </td>
                          <td className={cn(CELL, 'text-right tabular-nums')}>
                            {row.critical ? `${formatNumber(row.critical.total_float)} j` : '—'}
                          </td>
                          <td className={cn(CELL, 'text-right tabular-nums')}>
                            {formatPercent(task.progress)}
                          </td>
                        </tr>
                      )
                    })}
            </tbody>
          )
        })}
      </table>
    </div>
  )
}
