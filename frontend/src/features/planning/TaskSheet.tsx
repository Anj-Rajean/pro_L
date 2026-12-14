import type { ReactNode } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { formatDate } from '@/lib/format'

import { formatNumber, formatPercent, PRIORITY, TASK_STATUS } from '../business/labels'
import { ProgressBar, StatusBadge } from '../business/StatusBadge'
import type { ProjectDetail } from '../business/types'
import type { PlanningAction } from '../projects/PlanningDialogs'
import { isoOf, type Row } from './model'

function Item({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-footnote text-label-2">{label}</dt>
      <dd className="text-body">{children}</dd>
    </div>
  )
}

const days = (value: number | null | undefined) =>
  value === null || value === undefined ? '—' : `${formatNumber(value)} j ouvrés`

/** Fiche d'une tâche, identique dans toutes les vues : informations et actions permises. */
export function TaskSheet({
  project,
  row,
  onAction,
  onClose,
}: {
  project: ProjectDetail
  row: Row
  onAction: (action: PlanningAction) => void
  onClose: () => void
}) {
  const { task, stage, critical } = row
  const manage = project.can_manage
  const track = manage && project.status === 'en_cours' && !task.has_children
  const names = new Map(project.tasks.map((t) => [t.id, t.name]))
  const materials = project.materials.filter((m) => m.task_id === task.id)
  return (
    <Dialog open onClose={onClose} title={task.name} description={stage.name} size="lg">
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge map={TASK_STATUS} status={task.status} />
          {task.priority !== 'normale' ? <StatusBadge map={PRIORITY} status={task.priority} /> : null}
          {row.isCritical ? <Badge tone="danger">Critique</Badge> : null}
          {task.is_late ? <Badge tone="danger">En retard</Badge> : null}
          {row.milestone ? <Badge>Jalon</Badge> : null}
        </div>
        <div className="flex items-center gap-3">
          <ProgressBar value={task.progress} label={`Avancement de ${task.name}`} />
          <span className="text-body shrink-0 tabular-nums">{formatPercent(task.progress)}</span>
        </div>
        {task.description ? <p className="text-body whitespace-pre-line">{task.description}</p> : null}
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Item label="Début prévu">{formatDate(row.start === null ? null : isoOf(row.start))}</Item>
          <Item label="Fin prévue">{formatDate(row.end === null ? null : isoOf(row.end))}</Item>
          <Item label="Durée">{task.has_children ? 'Selon les sous-tâches' : days(task.duration_days)}</Item>
          <Item label="Début réel">{formatDate(task.actual_start_date)}</Item>
          <Item label="Fin réelle">{formatDate(task.actual_end_date)}</Item>
          <Item label="Effectif prévu">{task.planned_workers ?? '—'}</Item>
          {critical ? (
            <>
              <Item label="Marge totale">{days(critical.total_float)}</Item>
              <Item label="Marge libre">{days(critical.free_float)}</Item>
            </>
          ) : null}
        </dl>
        {task.depends_on.length ? (
          <p className="text-body">
            <span className="text-label-2">Après : </span>
            {task.depends_on.map((id) => names.get(id) ?? '?').join(', ')}
          </p>
        ) : null}
        {materials.length ? (
          <section aria-label="Matériaux de la tâche">
            <h3 className="text-headline mb-1 font-semibold">Matériaux</h3>
            <ul className="text-body">
              {materials.map((m) => (
                <li key={m.id}>
                  {m.name} : {formatNumber(m.used_quantity)} / {formatNumber(m.planned_quantity)} {m.unit}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {manage && !task.has_children ? (
            <Button
              variant="secondary"
              onClick={() => onAction({ kind: 'estimate', target: { kind: 'task', id: task.id } })}
            >
              Estimer cette tâche
            </Button>
          ) : null}
          <Button
            variant={track ? 'primary' : 'secondary'}
            onClick={() => onAction({ kind: 'progress', task })}
          >
            {track ? 'Saisir l’avancement' : 'Historique'}
          </Button>
          {track && task.progress < 100 ? (
            <Button variant="secondary" onClick={() => onAction({ kind: 'block', task })}>
              {task.status === 'bloquee' ? 'Débloquer' : 'Signaler un blocage'}
            </Button>
          ) : null}
          {manage ? (
            <>
              <Button
                variant="secondary"
                onClick={() => onAction({ kind: 'task', state: { mode: 'edit', task } })}
              >
                Modifier
              </Button>
              <Button variant="secondary" onClick={() => onAction({ kind: 'deps', task })}>
                Dépendances
              </Button>
              {row.depth < 2 ? (
                <Button
                  variant="secondary"
                  onClick={() => onAction({ kind: 'task', state: { mode: 'create', stage, parent: task } })}
                >
                  Ajouter une sous-tâche
                </Button>
              ) : null}
              <Button variant="destructive-plain" onClick={() => onAction({ kind: 'delete-task', task })}>
                Supprimer
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </Dialog>
  )
}
