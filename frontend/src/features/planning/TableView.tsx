import { ChevronDown, Copy, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'
import { useProjectAction } from '../projects/useProjectAction'
import type { Stage } from '../business/types'
import { useEstimates } from './useEstimates'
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
  const { notify } = useToast()
  const estimates = useEstimates(project.id, manage)
  const move = useProjectAction<{ stage: Stage; position: number; copy: boolean }>(
    project.id,
    ({ stage, position, copy }) => ({
      path: '/projects/' + project.id + '/stages' + (copy ? '' : '/' + stage.id),
      method: copy ? 'POST' : 'PUT',
      body: {
        name: copy ? ('Copie · ' + stage.name).slice(0, 120) : stage.name,
        description: stage.description,
        work_kind: stage.work_kind,
        position,
        duplicate_of: copy ? stage.id : undefined,
      },
    }),
  )
  const moveStage = (stage: Stage, position: number, copy = false) =>
    move.mutate({ stage, position, copy }, { onError: (e) => notify(errorMessage(e), 'error') })
  const dragged = useProjectAction<{ id: string; position: number }>(project.id, ({ id, position }) => {
    const task = project.tasks.find((t) => t.id === id)
    return {
      path: '/tasks/' + id,
      method: 'PUT',
      body: { name: task?.name, stage_id: task?.stage_id, parent_id: task?.parent_id, position },
    }
  })
  const filtered = rows.length < project.tasks.length
  // Sans filtre, une étape vide reste visible pour y ajouter des tâches.
  const stages = project.stages.filter((s) => !filtered || rows.some((r) => r.stage.id === s.id))
  return (
    <>
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="plain"
          onClick={() =>
            setClosed(
              closed.size
                ? new Set()
                : new Set([
                    ...stages.map((s) => s.id),
                    ...project.tasks.filter((t) => t.has_children).map((t) => t.id),
                  ]),
            )
          }
        >
          {closed.size ? 'Tout déplier' : 'Tout replier'}
        </Button>
      </div>
      <div className="rounded-card border-separator bg-surface shadow-card overflow-x-auto border">
        <table className="text-body w-full">
          <caption className="sr-only">Planning par étape, tâche et sous-tâche</caption>
          <thead className="text-footnote text-label-2 border-separator border-b text-left">
            <tr>
              <th className={HEAD}>Étape ou tâche</th>
              {manage ? <th className={HEAD}>Actions</th> : null}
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
            const leaves = project.tasks.filter(
              (t) => t.stage_id === stage.id && !t.has_children && !t.archive_reason,
            )
            const status = !leaves.length
              ? 'À planifier'
              : leaves.every((t) => t.validated_at && t.status === 'terminee' && t.progress === 100)
                ? 'Vérifiée'
                : leaves.some((t) => t.status === 'bloquee')
                  ? 'Bloquée'
                  : leaves.some((t) => t.progress > 0)
                    ? 'En cours'
                    : 'À faire'
            const starts = own.flatMap((r) => r.start ?? [])
            const ends = own.flatMap((r) => r.end ?? [])
            return (
              <tbody key={stage.id} className="border-separator border-b last:border-0">
                <tr
                  className="bg-accent-soft"
                  draggable={manage}
                  onDragStart={(e) => e.dataTransfer.setData('stage', stage.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const source = project.stages.find((t) => t.id === e.dataTransfer.getData('stage'))
                    if (manage && source && source.id !== stage.id) moveStage(source, stage.position)
                  }}
                >
                  <th scope="rowgroup" colSpan={3} className="px-2 py-1.5 text-left">
                    <div className="flex flex-wrap items-center gap-1">
                      {expander(stage.id, stage.name)}
                      <span className="font-semibold">
                        {stage.position}. {stage.name} · {own.length}{' '}
                        <small className="text-label-2">{status}</small>
                        {stage.description ? (
                          <small className="text-label-2 block">{stage.description}</small>
                        ) : null}
                      </span>
                      {manage ? (
                        <span className="ml-2 flex">
                          <Button
                            size="sm"
                            variant="plain"
                            aria-label={`Dupliquer l’étape ${stage.name}`}
                            icon={<Copy className="size-4" aria-hidden="true" />}
                            onClick={() => moveStage(stage, stage.position + 1, true)}
                          />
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
                  {manage ? (
                    <td className={CELL}>
                      {estimates.data?.find((e) => e.kind === 'stage' && e.stage_id === stage.id)?.result
                        .duration_days ?? '—'}{' '}
                      j
                    </td>
                  ) : null}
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
                        const prediction = manage
                          ? estimates.data?.find((e) => e.task_id === task.id)?.result.duration_days
                          : null
                        return (
                          <tr
                            key={task.id}
                            draggable={manage && !task.archive_reason}
                            onDragStart={(e) => e.dataTransfer.setData('task', task.id)}
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => {
                              const source = project.tasks.find(
                                (t) => t.id === e.dataTransfer.getData('task'),
                              )
                              if (
                                manage &&
                                source &&
                                source.id !== task.id &&
                                source.parent_id === task.parent_id &&
                                source.stage_id === task.stage_id
                              )
                                dragged.mutate(
                                  { id: source.id, position: task.position },
                                  { onError: (err) => notify(errorMessage(err), 'error') },
                                )
                            }}
                            className="border-separator hover:bg-fill/40 border-t"
                          >
                            <th scope="row" className="min-w-56 px-2 py-1 text-left font-normal">
                              <div
                                className="flex items-center gap-1"
                                style={{ paddingLeft: `${(row.depth + 1) * 1.25}rem` }}
                              >
                                {manage &&
                                  !task.has_children &&
                                  !task.archive_reason &&
                                  project.status === 'en_cours' && (
                                    <input
                                      type="checkbox"
                                      className="accent-accent"
                                      aria-label={'Actualiser l’avancement de ' + task.name}
                                      checked={task.status === 'terminee'}
                                      onChange={() =>
                                        onAction({
                                          kind: 'progress',
                                          task,
                                          value: task.progress < 100 ? 100 : undefined,
                                        })
                                      }
                                    />
                                  )}
                                {task.has_children ? expander(task.id, task.name) : null}
                                <button
                                  type="button"
                                  onClick={() => onOpen(task)}
                                  className="min-h-9 text-left font-medium hover:underline max-md:min-h-11"
                                >
                                  {task.name}
                                </button>
                                {task.archive_reason ? <Badge>Archivée</Badge> : null}
                                {task.work_kind === 'prior_study' ? <Badge>Étude préalable</Badge> : null}
                                {task.work_kind === 'reception' ? <Badge>Réception</Badge> : null}
                                {task.validated_at ? <Badge>Validée</Badge> : null}
                                {manage && project.materials.some((m) => m.task_id === task.id) ? (
                                  <Badge>Matériaux</Badge>
                                ) : null}
                                {row.isCritical ? <Badge tone="danger">Critique</Badge> : null}
                              </div>
                              {prediction != null && (
                                <p className="text-footnote pl-6">
                                  <span className="rounded bg-violet-100 px-2 text-violet-800">
                                    IA {prediction} j
                                  </span>{' '}
                                  <span className="text-accent">Retenu {task.duration_days ?? '—'} j</span>
                                </p>
                              )}
                            </th>
                            {manage ? (
                              <td className={CELL}>
                                {!task.archive_reason && row.depth < 2 && (
                                  <Button
                                    size="sm"
                                    variant="plain"
                                    aria-label={'Ajouter une sous-tâche à ' + task.name}
                                    onClick={() =>
                                      onAction({
                                        kind: 'task',
                                        state: { mode: 'create', stage, parent: task },
                                      })
                                    }
                                    icon={<Plus size={16} />}
                                  />
                                )}
                              </td>
                            ) : null}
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
    </>
  )
}
