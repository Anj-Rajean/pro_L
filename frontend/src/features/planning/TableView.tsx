import {
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  Plus,
  Ellipsis,
  Copy,
  Pencil,
  Trash2,
  ClockAlert,
} from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Button, buttonClass } from '@/components/ui/Button'
import { Dropdown } from '@/components/ui/Dropdown'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'
import { useProjectAction } from '../projects/useProjectAction'
import type { Stage, Task } from '../business/types'
import { useManualFloats } from './useManualFloats'
import { copyTaskRequest, delayTargets, taskActions } from './taskActions'
import { cn } from '@/lib/cn'

import { formatNumber, formatPercent, PRIORITY, TASK_STATUS } from '../business/labels'
import { StatusBadge } from '../business/StatusBadge'
import { dayOf, shortDay, type Row, type ViewProps } from './model'

// Les deux emplacements restent alignés quand une action est indisponible.
const ACTIONS = 'mx-auto grid w-fit grid-cols-[2.75rem_2.75rem] items-center'
const HEAD = 'px-3 py-2 font-medium whitespace-nowrap'
const CELL = 'px-3 py-3 whitespace-nowrap tabular-nums'

export function TableView({ project, rows, onOpen, onAction, onDelay, criticalTasks }: ViewProps) {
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
  const copyTask = useProjectAction<Task>(project.id, (task) => copyTaskRequest(project.id, task))
  const move = useProjectAction<{ stage: Stage; position: number; copy: boolean }>(
    project.id,
    ({ stage, position, copy }) => ({
      path: '/projects/' + project.id + '/stages' + (copy ? '' : '/' + stage.id),
      method: copy ? 'POST' : 'PUT',
      body: {
        name: copy ? ('Copie · ' + stage.name).slice(0, 120) : stage.name,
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
                            ...rows.map((r) => r.stage.id),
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
          const done = leaves.filter((t) => t.progress === 100).length
          const blocked = leaves.filter((t) => t.status === 'bloquee').length
          const late = leaves.filter((t) => t.is_late).length
          const reported = leaves.filter((t) => t.active_delay).length
          const critical = leaves.filter((t) =>
            criticalTasks?.some((c) => c.id === t.id && c.critical),
          ).length
          const incomplete = leaves.some((t) => !t.start_date || !t.end_date)
          const status = !leaves.length
            ? 'Vide'
            : done === leaves.length
              ? leaves.every((t) => t.validated_at)
                ? 'Validée'
                : 'Terminée'
              : leaves.some((t) => t.progress > 0)
                ? 'En cours'
                : 'À faire'
          const gap = stage.variance_days
          return (
            <tbody key={stage.id} className="border-separator border-b last:border-0">
              <tr
                data-empty={own.length === 0 || undefined}
                className={own.length ? 'bg-surface-2' : 'bg-surface text-label-2'}
                draggable={manage}
                onDragStart={(e) => e.dataTransfer.setData('stage', stage.id)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  const source = project.stages.find((t) => t.id === e.dataTransfer.getData('stage'))
                  if (manage && source && source.id !== stage.id) moveStage(source, stage.position)
                }}
              >
                <th scope="rowgroup" className="px-2 py-2 text-left">
                  <div className="flex items-center gap-1">
                    {own.length ? (
                      expander(stage.id, stage.name)
                    ) : (
                      <span aria-hidden="true" className="w-8 max-md:hidden" />
                    )}
                    <span className="min-w-0 flex-1 font-semibold wrap-anywhere">
                      <span className="text-label-2 text-footnote mr-2 font-medium tabular-nums">
                        {stage.position}.
                      </span>{' '}
                      {stage.name}
                      <span
                        className={cn(
                          'text-footnote text-label-2 font-normal',
                          own.length ? 'mt-0.5 block' : 'ml-2',
                        )}
                      >
                        {status}
                        {leaves.length > 0 && (
                          <>
                            {' '}
                            · {done}/{leaves.length} {leaves.length === 1 ? 'terminée' : 'terminées'}
                          </>
                        )}
                        {incomplete && ' · Planning incomplet'}
                        {critical > 0 && ` · ${critical} critique${critical > 1 ? 's' : ''}`}
                        {gap === 0 && ' · Écart 0 j'}
                        {gap != null && gap < 0 && ` · ${-gap} j d’avance`}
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
                        <Dropdown
                          floating
                          label={`Actions de l’étape ${stage.name}`}
                          triggerClassName={buttonClass('plain', 'sm', 'w-full')}
                          trigger={<Ellipsis className="size-5" aria-hidden="true" />}
                          items={[
                            {
                              label: 'Modifier',
                              icon: <Pencil className="size-4" />,
                              onSelect: () => onAction({ kind: 'stage', stage }),
                            },
                            {
                              label: 'Dupliquer',
                              icon: <Copy className="size-4" />,
                              disabled: move.isPending,
                              onSelect: () => moveStage(stage, stage.position + 1, true),
                            },
                            {
                              label: 'Supprimer',
                              destructive: true,
                              separated: true,
                              icon: <Trash2 className="size-4" />,
                              disabled: project.tasks.some(
                                (t) => t.stage_id === stage.id && !taskActions(project, t).remove,
                              ),
                              onSelect: () => onAction({ kind: 'delete-stage', stage }),
                            },
                          ]}
                        />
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
                  </>
                )}
                {!own.length ? (
                  <td colSpan={7} aria-hidden="true" />
                ) : (
                  <>
                    <td colSpan={2} data-status className="text-footnote px-3">
                      <div className="flex flex-wrap gap-1">
                        {reported > 0 && (
                          <Badge tone="warning">
                            {reported} retard{reported > 1 ? 's' : ''} signalé{reported > 1 ? 's' : ''}
                          </Badge>
                        )}
                        {late > 0 && (
                          <Badge tone="danger">
                            {late} échéance{late > 1 ? 's' : ''} dépassée{late > 1 ? 's' : ''}
                          </Badge>
                        )}
                        {blocked > 0 && (
                          <Badge tone="warning">
                            {blocked} blocage{blocked > 1 ? 's' : ''}
                          </Badge>
                        )}
                        {gap != null && gap > 0 && <Badge tone="danger">Étape en retard de {gap} j</Badge>}
                      </div>
                    </td>
                    <td data-start className={CELL}>
                      {stage.start_date ? shortDay(dayOf(stage.start_date)) : '—'}
                    </td>
                    <td data-end className={CELL}>
                      {stage.end_date ? shortDay(dayOf(stage.end_date)) : '—'}
                    </td>
                    <td data-duration className={cn(CELL, 'text-right')}>
                      {stage.duration_days != null ? `${formatNumber(stage.duration_days)} j` : '—'}
                    </td>
                    <td />
                    <td className={cn(CELL, 'text-right font-semibold tabular-nums')}>
                      {leaves.some((t) => t.duration_days != null && t.duration_days > 0)
                        ? formatPercent(stage.progress)
                        : '—'}
                    </td>
                  </>
                )}
              </tr>
              {closed.has(stage.id)
                ? null
                : own
                    .filter((r) => !hidden(r))
                    .map((row) => {
                      const { task } = row
                      const actions = taskActions(project, task)
                      const targets = onDelay ? delayTargets(project.tasks, stage.id, task) : []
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
                              {task.active_delay && <Badge tone="warning">Retard signalé</Badge>}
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
                                {!task.archive_reason && (
                                  <Dropdown
                                    floating
                                    label={`Actions de la tâche ${task.name}`}
                                    triggerClassName={buttonClass('plain', 'sm', 'w-full')}
                                    trigger={<Ellipsis className="size-5" aria-hidden="true" />}
                                    items={[
                                      {
                                        label: 'Modifier',
                                        icon: <Pencil className="size-4" />,
                                        disabled: !actions.editable,
                                        onSelect: () =>
                                          onAction({ kind: 'task', state: { mode: 'edit', task } }),
                                      },
                                      ...(onDelay
                                        ? [
                                            {
                                              label:
                                                targets.length && targets.every((t) => t.active_delay)
                                                  ? 'Résoudre le retard'
                                                  : 'Signaler un retard',
                                              icon: <ClockAlert className="size-4" />,
                                              disabled:
                                                !targets.length ||
                                                !['planifie', 'en_cours'].includes(project.status),
                                              onSelect: () => onDelay(stage, task),
                                            },
                                          ]
                                        : []),
                                      {
                                        label: 'Dupliquer',
                                        icon: <Copy className="size-4" />,
                                        disabled: copyTask.isPending,
                                        onSelect: () =>
                                          copyTask.mutate(task, {
                                            onSuccess: () => notify('Tâche dupliquée.'),
                                            onError: (e) => notify(errorMessage(e), 'error'),
                                          }),
                                      },
                                      {
                                        label: 'Supprimer',
                                        destructive: true,
                                        separated: true,
                                        icon: <Trash2 className="size-4" />,
                                        disabled: !actions.remove,
                                        onSelect: () => onAction({ kind: 'delete-task', task }),
                                      },
                                    ]}
                                  />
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
