import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Select } from '@/components/ui/Select'
import { Input, Textarea } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import type { ProjectDetail, Stage, Task } from '../business/types'
import { useDemand } from '../business/queries'
import {
  BlockDialog,
  DependenciesDialog,
  EndDatePreview,
  ProgressDialog,
  TaskFormDialog,
  type TaskDialogState,
} from './TaskDialogs'
import { useDraftEstimate } from '../planning/useDraftEstimate'
import { useEstimateEligibility, type EstimateTarget } from '../planning/estimateEligibility'
import { ProjectEstimateDialog } from '../planning/ProjectEstimates'
import { hasStarted, taskActions } from '../planning/taskActions'
import { PlanningFields } from '../planning/PlanningFields'
import { useProjectAction } from './useProjectAction'
import './PlanningForm.css'

/** L’ordre affiché est celui qui résultera de l’insertion ou du déplacement. */
function stageStart(project: ProjectDetail, stage: Stage | null, position: number) {
  const preceding = project.stages
    .filter((s) => s.id !== stage?.id)
    .sort((a, b) => a.position - b.position)
    .slice(0, Math.max(0, position - 1))
  const tasks = project.tasks.filter((t) => !t.archive_reason)
  const links = new Set(tasks.filter((t) => t.stage_id === stage?.id).flatMap((t) => t.depends_on))
  const prerequisites = tasks.filter((t) => t.stage_id !== stage?.id && links.has(t.id))
  let previous: string | null = null
  for (const item of preceding) {
    const ends = tasks.flatMap((t) => (t.stage_id === item.id && t.end_date ? [t.end_date] : []))
    previous = ends.sort().at(-1) ?? item.end_date ?? previous
  }
  const minimum =
    [project.start_date, previous, ...prerequisites.map((t) => t.end_date)]
      .filter((d): d is string => !!d)
      .sort()
      .at(-1) ?? ''
  return { minimum, previous }
}

function StageDialog({
  project,
  stage,
  onClose,
}: {
  project: ProjectDetail
  stage: Stage | null
  onClose: () => void
}) {
  const { notify } = useToast()
  const [name, setName] = useState(stage?.name ?? '')
  const [description, setDescription] = useState(stage?.description ?? '')
  const [kind, setKind] = useState(stage?.work_kind ?? 'work')
  const [position, setPosition] = useState(String(stage?.position ?? project.stages.length + 1))
  const [error, setError] = useState<string | null>(null)
  const action = useProjectAction<Record<string, unknown>>(project.id, (body) =>
    stage
      ? { path: `/projects/${project.id}/stages/${stage.id}`, method: 'PUT', body }
      : { path: `/projects/${project.id}/stages`, method: 'POST', body },
  )
  const initialStart = stage?.start_override ? (stage.start_date ?? stage.start_override) : ''
  const [manualStart, setManualStart] = useState(initialStart)
  const [days, setDays] = useState(String(stage?.duration_days ?? ''))
  const started =
    !!stage &&
    (stage.progress > 0 ||
      project.tasks.some((t) => t.stage_id === stage.id && !t.archive_reason && hasStarted(t)))
  const { minimum, previous } = stageStart(project, stage, Number(position))
  const automatic =
    stage?.position === Number(position) && !stage.start_override ? (stage.start_date ?? minimum) : minimum
  const start = manualStart || automatic
  const duration = days === '' ? null : Number(days)
  const changedStart = manualStart !== initialStart
  const changedDuration = duration !== (stage?.duration_days ?? null)
  const availability = useEstimateEligibility(project)
  const demand = useDemand(project.request_id)
  const stageCheck = availability.stage(stage ? { id: stage.id, name } : null, demand.data?.region)
  const estimate = useDraftEstimate(
    project,
    { kind: 'stage', name, startDate: start || undefined, ...(stage && { id: stage.id }) },
    onClose,
    started
      ? 'Cette étape a commencé. Son calendrier est en lecture seule.'
      : start && start < minimum
        ? 'Vérifiez le début prévu.'
        : stageCheck.enabled
          ? undefined
          : stageCheck.reason,
    (value) => setDays(String(value)),
  )
  if (estimate.review) return estimate.review
  const max = project.stages.length + (stage ? 0 : 1)
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      className="planning-dialog"
      title={stage ? `Modifier l’étape « ${stage.name} »` : 'Nouvelle étape'}
      footer={
        <>
          <Button variant="plain" className="text-label-2!" onClick={onClose}>
            Annuler
          </Button>
          <Button
            className="px-6!"
            loading={action.isPending || estimate.saving || estimate.calculating}
            type="submit"
            form="stage-form"
          >
            {estimate.ready ? 'Enregistrer et examiner' : 'Enregistrer'}
          </Button>
        </>
      }
    >
      <form
        id="stage-form"
        data-planning-form
        noValidate
        className="planning-form @container flex flex-col gap-6"
        onSubmit={(event) => {
          event.preventDefault()
          if (action.isPending || estimate.saving || estimate.calculating) return
          setError(null)
          const pos = Number(position)
          if (!started && start && start < minimum)
            return setError('Début possible dès le ' + formatDate(minimum) + '.')
          if (
            !started &&
            duration != null &&
            (!(duration > 0 && duration <= 1000) || !/^\d+(\.\d{1,2})?$/.test(days))
          )
            return setError(
              'Indiquez une durée positive de 1 000 jours au maximum, avec deux décimales au plus.',
            )
          if (!name.trim()) return setError('Le nom est obligatoire.')
          if (!Number.isInteger(pos) || pos < 1 || pos > max) return setError(`Position entre 1 et ${max}.`)
          if (
            estimate.ready &&
            !changedStart &&
            !changedDuration &&
            stage &&
            name === stage.name &&
            description === (stage.description ?? '') &&
            kind === (stage.work_kind ?? 'work') &&
            pos === stage.position
          )
            return void estimate.finish(project)
          action.mutate(
            {
              name: name.trim(),
              position: pos,
              ...(!started && changedStart && { start_date: manualStart || null }),
              ...(!started && changedDuration && { duration_days: duration }),
              ...(description || stage ? { description: description.trim() || null } : {}),
              ...(kind !== 'work' || stage ? { work_kind: kind } : {}),
            },
            {
              onSuccess: (updated) => {
                notify(stage ? 'Étape modifiée.' : 'Étape ajoutée.')
                void estimate.finish(updated)
              },
              onError: (e) => setError(errorMessage(e)),
            },
          )
        }}
      >
        {error ? (
          <p className="text-danger text-body" role="alert">
            {error}
          </p>
        ) : null}
        <PlanningFields variant="plain" title="Informations">
          <Input
            placeholder="Ex. Fondations"
            label="Nom de l’étape"
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Textarea
            label="Description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={2000}
          />
        </PlanningFields>
        <hr className="border-separator my-1" />
        <PlanningFields variant="plain" title="Organisation du chantier">
          <div className="grid gap-x-4 gap-y-5 @min-[28rem]:grid-cols-[minmax(0,1fr)_9rem]">
            <Select
              label="Nature par défaut des nouvelles tâches"
              value={kind}
              onChange={(e) => setKind(e.target.value as typeof kind)}
              options={[
                { value: 'work', label: 'Travaux et études d’exécution' },
                { value: 'prior_study', label: 'Étude préalable réalisée' },
                { value: 'reception', label: 'Réception et clôture' },
              ]}
            />
            <Input
              label="Position"
              hint={`De 1 à ${max}.`}
              type="number"
              min={1}
              max={max}
              value={position}
              onChange={(e) => setPosition(e.target.value)}
            />
          </div>
        </PlanningFields>
        <hr className="border-separator my-1" />
        <PlanningFields variant="plain" title="Calendrier">
          <div className="grid gap-x-4 gap-y-5 @min-[25rem]:grid-cols-2">
            <Input
              label="Début"
              type="date"
              value={start}
              readOnly={started}
              min={minimum || '2000-01-01'}
              max="2100-12-31"
              onChange={(event) => setManualStart(event.target.value)}
              error={
                !started && start && start < minimum
                  ? 'Début possible dès le ' + formatDate(minimum) + '.'
                  : undefined
              }
              hint={
                manualStart && !started ? (
                  <button type="button" className="text-accent" onClick={() => setManualStart('')}>
                    Revenir au début automatique
                  </button>
                ) : previous && previous === minimum ? (
                  'Fin des travaux précédents.'
                ) : minimum === project.start_date ? (
                  'Début du projet.'
                ) : minimum ? (
                  'Fin des tâches préalables.'
                ) : undefined
              }
            />
            <Input
              label="Durée (jours ouvrés)"
              type="number"
              min={0.01}
              max={1000}
              step="0.01"
              placeholder="À définir"
              action={estimate.durationAction}
              readOnly={started}
              value={days}
              onChange={(event) => {
                estimate.dismiss()
                setDays(event.target.value)
              }}
            />
            {start && duration != null && duration > 0 && (
              <EndDatePreview projectId={project.id} start={start} duration={duration} />
            )}
          </div>
          {estimate.panel}
        </PlanningFields>
      </form>
    </Dialog>
  )
}

export type PlanningAction =
  | { kind: 'task'; state: TaskDialogState }
  | { kind: 'progress'; task: Task; value?: number }
  | { kind: 'block'; task: Task }
  | { kind: 'deps'; task: Task }
  | { kind: 'stage'; stage: Stage | null }
  | { kind: 'estimate'; target: EstimateTarget }
  | { kind: 'delete-task'; task: Task }
  | { kind: 'delete-stage'; stage: Stage }

/** Fenêtres de saisie du planning, communes à la page du projet et à toutes les vues. */
export function PlanningDialogs({
  project,
  pending,
  onClose,
}: {
  project: ProjectDetail
  pending: PlanningAction | null
  onClose: () => void
}) {
  const { notify } = useToast()
  const del = useProjectAction<{ path: string }>(project.id, ({ path }) => ({ path, method: 'DELETE' }))

  return (
    <>
      {pending?.kind === 'task' ? (
        <TaskFormDialog project={project} state={pending.state} onClose={onClose} />
      ) : null}
      {pending?.kind === 'progress' ? (
        <ProgressDialog
          project={project}
          task={pending.task}
          initial={pending.value}
          editable={taskActions(project, pending.task).progress}
          onClose={onClose}
        />
      ) : null}
      {pending?.kind === 'block' ? (
        <BlockDialog project={project} task={pending.task} onClose={onClose} />
      ) : null}
      {pending?.kind === 'deps' ? (
        <DependenciesDialog project={project} task={pending.task} onClose={onClose} />
      ) : null}
      {pending?.kind === 'stage' ? (
        <StageDialog project={project} stage={pending.stage} onClose={onClose} />
      ) : null}
      {pending?.kind === 'estimate' ? (
        <ProjectEstimateDialog project={project} target={pending.target} onClose={onClose} />
      ) : null}
      <ConfirmDialog
        open={pending?.kind === 'delete-task' || pending?.kind === 'delete-stage'}
        title={
          pending?.kind === 'delete-stage'
            ? 'Supprimer cette étape et ses tâches ?'
            : 'Supprimer cette tâche et ses sous-tâches ?'
        }
        description="Les sous-tâches seront supprimées. Réaffectez les ressources et les dépendances avant de continuer. En présence de relevés ou photos, archivez la tâche depuis sa fiche."
        confirmLabel="Supprimer"
        destructive
        onClose={onClose}
        onConfirm={async () => {
          const path =
            pending?.kind === 'delete-stage'
              ? `/projects/${project.id}/stages/${pending.stage.id}`
              : pending?.kind === 'delete-task'
                ? `/tasks/${pending.task.id}`
                : null
          if (!path) return
          try {
            await del.mutateAsync({ path })
            notify('Supprimé.')
          } catch (e) {
            notify(errorMessage(e), 'error')
          }
          onClose()
        }}
      />
    </>
  )
}
