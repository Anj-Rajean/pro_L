import { ChartNoAxesColumnIncreasing, ChevronDown, Plus } from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'
import { useProjectAction } from '../projects/useProjectAction'
import type { Stage } from '../business/types'
import { useManualFloats } from './useManualFloats'
import { taskActions } from './taskActions'
import { cn } from '@/lib/cn'

import { formatNumber, formatPercent, PRIORITY, TASK_STATUS } from '../business/labels'
import { StatusBadge } from '../business/StatusBadge'
import { shortDay, type Row, type ViewProps } from './model'

// Les deux emplacements restent alignés quand une action est indisponible.
const ACTIONS = 'grid grid-cols-[minmax(5rem,1fr)_2.75rem] items-center px-1'
const HEAD = 'px-3 py-2 font-medium whitespace-nowrap'
const CELL = 'px-3 py-3 whitespace-nowrap tabular-nums'

export function TableView({ project, rows, onOpen, onAction }: ViewProps) {
  const { floats } = useManualFloats(project.id)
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
  const filtered = rows.length < project.tasks.length
  // Sans filtre, une étape vide reste visible pour y ajouter des tâches.
  const stages = project.stages.filter((s) => !filtered || rows.some((r) => r.stage.id === s.id))
  return (
    <div className="rounded-card border-separator bg-surface overflow-x-auto border">
      <table className="planning-list text-body w-full">
        <caption className="sr-only">Planning par étape, tâche et sous-tâche</caption>
        <colgroup span={manage ? 2 : 1} />
        <colgroup span={2} />
        <colgroup span={4} />
        <colgroup span={1} />
        <thead className="text-footnote text-label-2 border-separator border-b text-left">
          <tr className="text-label border-separator border-b max-md:hidden! [&>th]:px-3 [&>th]:py-3 [&>th]:font-semibold">
            <th scope="colgroup" colSpan={manage ? 2 : 1}>
              Travaux
            </th>
            <th scope="colgroup" colSpan={2}>
              Suivi
            </th>
            <th scope="colgroup" colSpan={4}>
              Calendrier
            </th>
            <th scope="col" rowSpan={2} className="text-right">
              Avancement
            </th>
          </tr>
          <tr>
            <th className="px-3 py-1 font-medium whitespace-nowrap">
              <div className="flex items-center justify-between gap-2">
                <span>Étape ou tâche</span>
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
            </th>
            {manage ? <th className={cn(HEAD, 'text-center')}>Actions</th> : null}
            <th className={HEAD}>Statut</th>
            <th className={HEAD}>Priorité</th>
            <th className={HEAD}>Début</th>
            <th className={HEAD}>Fin</th>
            <th className={cn(HEAD, 'text-right')}>Durée</th>
            <th className={cn(HEAD, 'text-right')}>Marge</th>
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
              : leaves.every((t) => t.progress === 100)
                ? 'À vérifier'
                : leaves.some((t) => t.status === 'bloquee')
                  ? 'Bloquée'
                  : leaves.some((t) => t.progress > 0)
                    ? 'En cours'
                    : 'À faire'
          const starts = own.flatMap((r) => r.start ?? [])
          const ends = own.flatMap((r) => (r.task.end_date || r.task.has_children ? (r.end ?? []) : []))
          return (
            <tbody key={stage.id} className="border-separator border-b last:border-0">
              <tr
                className="bg-surface-2"
                draggable={manage}
                onDragStart={(e) => e.dataTransfer.setData('stage', stage.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const source = project.stages.find((t) => t.id === e.dataTransfer.getData('stage'))
                  if (manage && source && source.id !== stage.id) moveStage(source, stage.position)
                }}
              >
                <th scope="rowgroup" colSpan={manage ? 1 : 3} className="px-2 py-2 text-left">
                  <div className="flex items-center gap-1">
                    {expander(stage.id, stage.name)}
                    <span className="min-w-0 flex-1 font-semibold wrap-anywhere">
                      <span className="text-label-2 text-footnote mr-2 font-medium tabular-nums">
                        {stage.position}.
                      </span>{' '}
                      {stage.name}
                      <span className="text-footnote text-label-2 mt-0.5 block font-normal">
                        {own.length} {own.length > 1 ? 'tâches' : 'tâche'} · {status}
                      </span>
                      {stage.description ? (
                        <small className="text-label-2 mt-1 block font-normal">{stage.description}</small>
                      ) : null}
                    </span>
                  </div>
                </th>
                {manage && (
                  <>
                    <td data-add className="whitespace-nowrap">
                      <div className={ACTIONS}>
                        <Button
                          size="sm"
                          variant="plain"
                          title="Modifier l’étape"
                          aria-label={`Modifier l’étape ${stage.name}`}
                          className="col-start-1 row-start-1 px-2! font-medium!"
                          onClick={() => onAction({ kind: 'stage', stage })}
                        >
                          Modifier
                        </Button>
                        <Button
                          size="sm"
                          variant="plain"
                          className="col-start-2 row-start-1"
                          title="Ajouter une tâche"
                          aria-label={`Ajouter une tâche à ${stage.name}`}
                          icon={<Plus className="size-4" aria-hidden="true" />}
                          onClick={() => {
                            if (closed.has(stage.id)) toggle(stage.id)
                            onAction({ kind: 'task', state: { mode: 'create', stage, parent: null } })
                          }}
                        />
                      </div>
                    </td>
                    <td colSpan={2} data-stage-actions>
                      <div className="grid grid-cols-2 items-center">
                        <Button
                          size="sm"
                          variant="plain"
                          title="Dupliquer l’étape"
                          aria-label={`Dupliquer l’étape ${stage.name}`}
                          className="px-2! font-medium!"
                          onClick={() => moveStage(stage, stage.position + 1, true)}
                        >
                          Dupliquer
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive-plain"
                          disabled={project.tasks.some(
                            (t) => t.stage_id === stage.id && !taskActions(project, t).remove,
                          )}
                          title="Supprimer l’étape"
                          aria-label={`Supprimer l’étape ${stage.name}`}
                          className="px-2! font-medium!"
                          onClick={() => onAction({ kind: 'delete-stage', stage })}
                        >
                          Supprimer
                        </Button>
                      </div>
                    </td>
                  </>
                )}
                <td data-start className={CELL}>
                  {starts.length ? shortDay(Math.min(...starts)) : '—'}
                </td>
                <td data-end className={CELL}>
                  {ends.length ? shortDay(Math.max(...ends)) : '—'}
                </td>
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
                      const actions = taskActions(project, task)
                      return (
                        <tr key={task.id} className="border-separator hover:bg-fill/40 border-t">
                          <th scope="row" className="min-w-56 px-2 py-2 text-left font-normal">
                            <div
                              className="flex flex-wrap items-center gap-1 md:ml-3"
                              style={{ paddingLeft: `${row.depth * 1.25}rem` }}
                            >
                              {row.depth > 0 && (
                                <span
                                  aria-hidden="true"
                                  className="border-separator mr-1 mb-2 h-3 w-3 shrink-0 rounded-bl-md border-b border-l"
                                />
                              )}
                              {task.has_children ? expander(task.id, task.name) : null}
                              <button
                                type="button"
                                onClick={() => onOpen(task)}
                                className={cn(
                                  'min-h-9 max-w-[calc(100%-3rem)] min-w-0 text-left wrap-anywhere hover:underline max-md:min-h-11',
                                  task.has_children ? 'font-semibold' : 'font-medium',
                                )}
                              >
                                {task.name}
                              </button>
                              {task.archive_reason ? <Badge>Archivée</Badge> : null}
                              {task.work_kind === 'prior_study' ? <Badge>Étude préalable</Badge> : null}
                              {task.work_kind === 'reception' ? <Badge>Réception</Badge> : null}
                              {task.validated_at ? (
                                <Badge>Validée</Badge>
                              ) : task.progress === 100 && !task.has_children && !task.archive_reason ? (
                                <Badge tone="warning">À vérifier</Badge>
                              ) : null}
                              {manage && project.materials.some((m) => m.task_id === task.id) ? (
                                <Badge>Matériaux</Badge>
                              ) : null}
                              {row.isCritical ? <Badge tone="danger">Critique</Badge> : null}
                            </div>
                          </th>
                          {manage ? (
                            <td className="whitespace-nowrap" data-add>
                              <div className={ACTIONS}>
                                {actions.editable && (
                                  <Button
                                    size="sm"
                                    variant="plain"
                                    className="col-start-1 row-start-1 px-2! font-medium!"
                                    aria-label={`Modifier la tâche ${task.name}`}
                                    onClick={() => onAction({ kind: 'task', state: { mode: 'edit', task } })}
                                  >
                                    Modifier
                                  </Button>
                                )}
                                {actions.split && row.depth < 2 && (
                                  <Button
                                    size="sm"
                                    variant="plain"
                                    className="col-start-2 row-start-1"
                                    title="Ajouter une sous-tâche"
                                    aria-label={'Ajouter une sous-tâche à ' + task.name}
                                    onClick={() => {
                                      if (closed.has(task.id)) toggle(task.id)
                                      onAction({
                                        kind: 'task',
                                        state: { mode: 'create', stage, parent: task },
                                      })
                                    }}
                                    icon={<Plus size={16} />}
                                  />
                                )}
                              </div>
                            </td>
                          ) : null}
                          <td className={CELL} data-status>
                            <StatusBadge map={TASK_STATUS} status={task.status} />
                          </td>
                          <td className={CELL}>
                            <StatusBadge map={PRIORITY} status={task.priority} />
                          </td>
                          <td data-start className={CELL}>
                            {row.start === null ? '—' : shortDay(row.start)}
                          </td>
                          <td data-end className={cn(CELL, task.is_late && 'text-danger font-semibold')}>
                            {row.end === null || (!task.has_children && !task.end_date)
                              ? '—'
                              : shortDay(row.end)}
                            {task.is_late ? <span className="sr-only"> (en retard)</span> : null}
                          </td>
                          <td data-duration className={cn(CELL, 'text-right tabular-nums')}>
                            {task.has_children || task.duration_days === null
                              ? '—'
                              : row.milestone
                                ? 'Jalon'
                                : `${formatNumber(task.duration_days)} j`}
                          </td>
                          <td className={cn(CELL, 'text-right tabular-nums')}>
                            {floats[task.id] != null ? (
                              <span
                                title={
                                  row.critical
                                    ? `Marge calculée : ${formatNumber(row.critical.total_float)} j`
                                    : 'Marge calculée indisponible'
                                }
                              >
                                {formatNumber(floats[task.id])} j
                                <span className="text-label-2 block text-xs">Locale</span>
                              </span>
                            ) : row.critical ? (
                              `${formatNumber(row.critical.total_float)} j`
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className={cn(CELL, 'text-right font-medium tabular-nums')}>
                            <div className="flex items-center justify-end gap-2 md:gap-3">
                              <div className="w-12 shrink-0 md:w-16">
                                <div className="text-[13px] leading-4">{formatPercent(task.progress)}</div>
                                <div
                                  aria-hidden="true"
                                  className="bg-fill mt-1 h-[3px] overflow-hidden rounded-full"
                                >
                                  <div
                                    className="bg-accent h-full rounded-full"
                                    style={{ width: `${task.progress}%` }}
                                  />
                                </div>
                              </div>
                              {actions.progress && (
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  className="border-separator-strong text-label-2! hover:bg-fill! hover:text-label! h-7! gap-1! rounded-full border bg-transparent! px-2! text-[12px]! font-medium!"
                                  icon={
                                    <ChartNoAxesColumnIncreasing
                                      size={13}
                                      strokeWidth={1.75}
                                      aria-hidden="true"
                                    />
                                  }
                                  title="Mettre à jour l'avancement"
                                  aria-label={`Actualiser l’avancement de ${task.name}`}
                                  onClick={() => onAction({ kind: 'progress', task })}
                                >
                                  Actualiser
                                </Button>
                              )}
                            </div>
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
