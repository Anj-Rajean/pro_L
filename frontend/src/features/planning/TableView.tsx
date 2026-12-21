import {
  ChevronDown,
  ChevronsDownUp,
  ChevronsUpDown,
  Copy,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'
import { useProjectAction } from '../projects/useProjectAction'
import type { Stage } from '../business/types'
import { useEstimateAccess, useEstimates } from './useEstimates'
import { cn } from '@/lib/cn'

import { formatNumber, formatPercent, PRIORITY, TASK_STATUS } from '../business/labels'
import { StatusBadge } from '../business/StatusBadge'
import { shortDay, type Row, type ViewProps } from './model'

const HEAD = 'px-3 py-2 font-medium whitespace-nowrap'
const CELL = 'px-3 py-2 whitespace-nowrap'

function EstimateButton({
  prediction,
  label,
  onClick,
}: {
  prediction?: number | null
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="text-footnote inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2 font-medium text-[color:light-dark(var(--color-violet-800),var(--color-violet-300))] hover:bg-violet-400/15 max-md:min-h-11"
      aria-label={label}
      title={prediction == null ? label : 'Comparer ou relancer l’estimation'}
      onClick={onClick}
    >
      <Sparkles size={15} aria-hidden="true" />
      {prediction == null ? 'Estimer' : `IA · ${formatNumber(prediction)} j`}
    </button>
  )
}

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
  const { writable } = useEstimateAccess(project)
  const estimates = useEstimates(project.id, writable)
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
    <div className="rounded-card border-separator bg-surface shadow-card overflow-x-auto border">
      <table className="planning-list text-body w-full">
        <caption className="sr-only">Planning par étape, tâche et sous-tâche</caption>
        <thead className="text-footnote text-label-2 border-separator border-b text-left">
          <tr>
            <th className="px-3 py-1 font-medium whitespace-nowrap">
              <div className="flex items-center justify-between gap-2">
                <span>
                  Étape ou tâche <span className="text-caption text-label-2 hidden xl:inline">· Début ↑</span>
                </span>
                <Button
                  size="sm"
                  variant="plain"
                  icon={
                    closed.size ? (
                      <ChevronsUpDown size={15} aria-hidden="true" />
                    ) : (
                      <ChevronsDownUp size={15} aria-hidden="true" />
                    )
                  }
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
          const ends = own.flatMap((r) => (r.task.end_date || r.task.has_children ? (r.end ?? []) : []))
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
                <th scope="rowgroup" colSpan={manage ? 4 : 3} className="px-2 py-1.5 text-left">
                  <div className="flex flex-wrap items-center gap-1">
                    {expander(stage.id, stage.name)}
                    <span className="min-w-0 flex-1 font-semibold break-words max-md:basis-[75%]">
                      {stage.position}. {stage.name}{' '}
                      <span className="text-footnote text-label-2 ml-1 inline-block font-normal">
                        {own.length} {own.length > 1 ? 'tâches' : 'tâche'} · {status}
                      </span>
                      {stage.description ? (
                        <small className="text-label-2 block">{stage.description}</small>
                      ) : null}
                    </span>
                    {manage ? (
                      <span className="flex flex-wrap items-center max-md:w-full max-md:justify-between">
                        {writable && (
                          <EstimateButton
                            prediction={
                              estimates.data?.find((e) => e.kind === 'stage' && e.stage_id === stage.id)
                                ?.result.duration_days
                            }
                            label={`Estimer l’étape ${stage.name}`}
                            onClick={() =>
                              onAction({ kind: 'estimate', target: { kind: 'stage', id: stage.id } })
                            }
                          />
                        )}
                        <Button
                          size="sm"
                          variant="plain"
                          title="Dupliquer l’étape"
                          aria-label={`Dupliquer l’étape ${stage.name}`}
                          icon={<Copy className="size-4" aria-hidden="true" />}
                          onClick={() => moveStage(stage, stage.position + 1, true)}
                        />
                        <Button
                          size="sm"
                          variant="plain"
                          title="Ajouter une tâche"
                          aria-label={`Ajouter une tâche à ${stage.name}`}
                          icon={<Plus className="size-4" aria-hidden="true" />}
                          onClick={() => {
                            if (closed.has(stage.id)) toggle(stage.id)
                            onAction({ kind: 'task', state: { mode: 'create', stage, parent: null } })
                          }}
                        />
                        <Button
                          size="sm"
                          variant="plain"
                          title="Modifier l’étape"
                          aria-label={`Modifier l’étape ${stage.name}`}
                          icon={<Pencil className="size-4" aria-hidden="true" />}
                          onClick={() => onAction({ kind: 'stage', stage })}
                        />
                        <Button
                          size="sm"
                          variant="destructive-plain"
                          title="Supprimer l’étape"
                          aria-label={`Supprimer l’étape ${stage.name}`}
                          icon={<Trash2 className="size-4" aria-hidden="true" />}
                          onClick={() => onAction({ kind: 'delete-stage', stage })}
                        />
                      </span>
                    ) : null}
                  </div>
                </th>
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
                      const prediction = manage
                        ? estimates.data?.find((e) => e.task_id === task.id)?.result.duration_days
                        : null
                      return (
                        <tr key={task.id} className="border-separator hover:bg-fill/40 border-t">
                          <th scope="row" className="min-w-56 px-2 py-1 text-left font-normal">
                            <div
                              className="flex flex-wrap items-center gap-1 md:ml-4"
                              style={{ paddingLeft: `${row.depth * 1.25}rem` }}
                            >
                              {manage &&
                                !task.has_children &&
                                !task.archive_reason &&
                                project.status === 'en_cours' && (
                                  <input
                                    type="checkbox"
                                    className="accent-accent mr-1 size-4 shrink-0 cursor-pointer max-md:size-5"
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
                                className="min-h-9 max-w-[calc(100%-3rem)] min-w-0 text-left font-medium wrap-anywhere hover:underline max-md:min-h-11"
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
                          </th>
                          {manage ? (
                            <td className="whitespace-nowrap" data-add>
                              <div className="flex items-center justify-end">
                                {writable && !task.has_children && !task.archive_reason && (
                                  <EstimateButton
                                    label={'Prédiction IA pour ' + task.name}
                                    prediction={prediction}
                                    onClick={() =>
                                      onAction({ kind: 'estimate', target: { kind: 'task', id: task.id } })
                                    }
                                  />
                                )}
                                {!task.archive_reason && row.depth < 2 && (
                                  <Button
                                    size="sm"
                                    variant="plain"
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
                            {row.critical ? `${formatNumber(row.critical.total_float)} j` : '—'}
                          </td>
                          <td className={cn(CELL, 'text-accent text-right font-semibold tabular-nums')}>
                            {formatPercent(task.progress)}
                            <div aria-hidden="true" className="bg-fill mt-1 h-1 overflow-hidden rounded-full">
                              <div
                                className="bg-accent h-full rounded-full"
                                style={{ width: `${task.progress}%` }}
                              />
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
