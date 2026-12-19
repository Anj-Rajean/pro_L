import { useState, type ReactNode } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { formatDate } from '@/lib/format'

import { formatNumber, formatPercent, PRIORITY, TASK_STATUS } from '../business/labels'
import { ProgressBar, StatusBadge } from '../business/StatusBadge'
import type { Material, ProjectDetail } from '../business/types'
import type { PlanningAction } from '../projects/PlanningDialogs'
import { useProjectAction } from '../projects/useProjectAction'
import { MaterialDialog } from '../projects/MaterialsPage'
import { Alert } from '@/components/ui/States'
import { Input } from '@/components/ui/Input'
import { errorMessage } from '@/lib/forms'
import { TaskLabor } from './TaskLabor'
import type { AiTaskResult, AiStageResult } from '../ai/types'
import { useEstimates } from './useEstimates'
import { isoOf, type Row } from './model'

function isTaskPrediction(result: AiTaskResult | AiStageResult): result is AiTaskResult {
  return 'labour_hours' in result && typeof result.labour_hours === 'number'
}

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
  const manage = project.can_manage && !task.archive_reason
  const [material, setMaterial] = useState<Material | 'new' | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const predictions = useEstimates(project.id, manage)
  const prediction: AiTaskResult | AiStageResult | null | undefined = manage
    ? predictions.data?.find((e) => e.task_id === task.id)?.result
    : null
  const action = useProjectAction<'copy' | 'archive'>(project.id, (mode) =>
    mode === 'copy'
      ? {
          path: '/projects/' + project.id + '/tasks',
          method: 'POST',
          body: {
            stage_id: stage.id,
            parent_id: task.parent_id,
            name: ('Copie · ' + task.name).slice(0, 160),
            description: task.description,
            priority: task.priority,
            duration_days: task.duration_days,
            work_kind: task.work_kind,
            planned_workers: task.planned_workers,
            quote_line_id: task.quote_line_id,
            unit: task.unit,
            target_quantity: task.target_quantity,
          },
        }
      : {
          path: '/tasks/' + task.id,
          method: 'PUT',
          body: { stage_id: stage.id, name: task.name, parent_id: task.parent_id, archive_reason: reason },
        },
  )
  const run = (mode: 'copy' | 'archive') =>
    action.mutate(mode, { onSuccess: () => onClose(), onError: (e) => setError(errorMessage(e)) })
  const track = manage && project.status === 'en_cours' && !task.has_children
  const names = new Map(project.tasks.map((t) => [t.id, t.name]))
  const materials = project.materials.filter((m) => m.task_id === task.id)
  return (
    <Dialog open onClose={onClose} title={task.name} description={stage.name} size="side">
      <div className="flex flex-col gap-5">
        <h3 className="font-semibold">Informations générales</h3>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge map={TASK_STATUS} status={task.status} />
          {task.priority !== 'normale' ? <StatusBadge map={PRIORITY} status={task.priority} /> : null}
          {task.validated_at ? <Badge>Travaux validés</Badge> : null}
          {task.archive_reason ? <Badge>Archivée · {task.archive_reason}</Badge> : null}
          {row.isCritical ? <Badge tone="danger">Critique</Badge> : null}
          {task.is_late ? <Badge tone="danger">En retard</Badge> : null}
          {row.milestone ? <Badge>Jalon</Badge> : null}
        </div>
        <div className="flex items-center gap-3">
          <ProgressBar value={task.progress} label={`Avancement de ${task.name}`} />
          <span className="text-body shrink-0 tabular-nums">{formatPercent(task.progress)}</span>
        </div>
        {task.description ? <p className="text-body whitespace-pre-line">{task.description}</p> : null}
        <h3 className="font-semibold">Planification</h3>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3">
          <Item label="Début prévu">{formatDate(row.start === null ? null : isoOf(row.start))}</Item>
          <Item label="Fin prévue">{formatDate(row.end === null ? null : isoOf(row.end))}</Item>
          <Item label="Durée">{task.has_children ? 'Selon les sous-tâches' : days(task.duration_days)}</Item>
          <Item label="Durée de référence">{days(task.baseline_days)}</Item>

          <Item label="Responsable">
            {project.engineer.first_name} {project.engineer.last_name}
          </Item>
          <Item label="Quantité constatée">
            {task.measured_quantity ?? 'À renseigner'} / {task.target_quantity ?? '—'} {task.unit}
          </Item>
          <Item label="Début initial">{formatDate(task.baseline_start ?? null)}</Item>
          <Item label="Fin initiale">{formatDate(task.baseline_end ?? null)}</Item>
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
        {prediction && (
          <section className="text-body rounded-lg border border-violet-300 p-3">
            <h3 className="font-semibold text-violet-600">Prédictions IA</h3>
            <p>Durée estimée · {days(prediction.duration_days)}</p>
            <p className="text-accent">Durée retenue · {days(task.duration_days)}</p>
            {isTaskPrediction(prediction) && <p>Main-d’œuvre · {formatNumber(prediction.labour_hours)} h</p>}
            {isTaskPrediction(prediction) &&
              prediction.materials?.map((m, i) => (
                <p key={i}>
                  {m.label} · {formatNumber(m.quantity)} {m.unit}
                </p>
              ))}
          </section>
        )}
        <h3 className="font-semibold">Ressources prévues et utilisées</h3>
        {materials.length ? (
          <section aria-label="Matériaux de la tâche">
            <h3 className="text-headline mb-1 font-semibold">Matériaux</h3>
            <ul className="text-body">
              {materials.map((m) => (
                <li key={m.id}>
                  {m.name} : {formatNumber(m.used_quantity)} / {formatNumber(m.planned_quantity)} {m.unit}
                  {manage ? (
                    <Button variant="plain" size="sm" onClick={() => setMaterial(m)}>
                      Modifier le matériau
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {manage ? (
          <Button variant="secondary" onClick={() => setMaterial('new')}>
            Ajouter un matériau
          </Button>
        ) : null}
        {material ? (
          <MaterialDialog
            project={project}
            taskId={task.id}
            material={material === 'new' ? null : material}
            onClose={() => setMaterial(null)}
          />
        ) : null}
        {manage || project.labor?.length ? <TaskLabor project={project} task={task} /> : null}
        <h3 className="font-semibold">Suivi et actions</h3>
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
              <Button variant="secondary" loading={action.isPending} onClick={() => run('copy')}>
                Dupliquer la tâche
              </Button>
              <Button variant="destructive-plain" onClick={() => onAction({ kind: 'delete-task', task })}>
                Supprimer
              </Button>
            </>
          ) : null}
        </div>
        {manage && !task.has_children ? (
          <details>
            <summary className="cursor-pointer">Retirer du périmètre</summary>
            <p className="text-footnote">
              L’archivage définitif conserve les relevés et retire la tâche du calcul des travaux.
            </p>
            <Input label="Motif de l’archivage" value={reason} onChange={(e) => setReason(e.target.value)} />
            <Button
              disabled={reason.trim().length < 3}
              loading={action.isPending}
              variant="destructive-plain"
              onClick={() => run('archive')}
            >
              Archiver définitivement
            </Button>
          </details>
        ) : null}
        {error ? <Alert>{error}</Alert> : null}
      </div>
    </Dialog>
  )
}
