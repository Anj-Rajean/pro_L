import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'

import type { ProjectDetail, Stage, Task } from '../business/types'
import { useDemand } from '../business/queries'
import {
  BlockDialog,
  DependenciesDialog,
  ProgressDialog,
  TaskFormDialog,
  type TaskDialogState,
} from './TaskDialogs'
import { useDraftEstimate } from '../planning/useDraftEstimate'
import { useEstimateEligibility, type EstimateTarget } from '../planning/estimateEligibility'
import { ProjectEstimateDialog } from '../planning/ProjectEstimates'
import { hasStarted, taskActions } from '../planning/taskActions'
import { useProjectAction } from './useProjectAction'
import './PlanningForm.css'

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
  const [error, setError] = useState<string | null>(null)
  const action = useProjectAction<Record<string, unknown>>(project.id, (body) =>
    stage
      ? { path: `/projects/${project.id}/stages/${stage.id}`, method: 'PUT', body }
      : { path: `/projects/${project.id}/stages`, method: 'POST', body },
  )
  const started =
    !!stage &&
    (stage.progress > 0 ||
      project.tasks.some((t) => t.stage_id === stage.id && !t.archive_reason && hasStarted(t)))
  const availability = useEstimateEligibility(project)
  const demand = useDemand(project.request_id)
  const stageCheck = availability.stage(stage ? { id: stage.id, name } : null, demand.data?.region)
  const estimate = useDraftEstimate(
    project,
    { kind: 'stage', name, ...(stage && { id: stage.id }) },
    onClose,
    started ? 'Cette étape a commencé.' : stageCheck.enabled ? undefined : stageCheck.reason,
  )
  if (estimate.review) return estimate.review
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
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
          if (!name.trim()) return setError('Le nom est obligatoire.')
          if (stage && name.trim() === stage.name) return void estimate.finish(project)
          action.mutate(
            { name: name.trim() },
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
        <Input
          placeholder="Ex. Fondations"
          label="Nom de l’étape"
          required
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <p className="text-label-2 text-footnote">
          Les dates, la durée et l’avancement sont calculés à partir des tâches.
        </p>
        {stage && estimate.durationAction && (
          <div>
            <div className="text-footnote flex items-center gap-2">
              Comparer la durée avec une estimation {estimate.durationAction}
            </div>
            {estimate.panel}
          </div>
        )}
      </form>
    </Dialog>
  )
}

export type PlanningAction =
  | { kind: 'task'; state: TaskDialogState }
  | { kind: 'progress'; task: Task; value?: number | null }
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
        description={
          pending?.kind === 'delete-stage' && !project.tasks.some((t) => t.stage_id === pending.stage.id)
            ? 'Cette étape est vide.'
            : 'Les sous-tâches seront supprimées. Réaffectez les ressources et les dépendances avant de continuer. En présence de relevés ou photos, archivez la tâche depuis sa fiche.'
        }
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
