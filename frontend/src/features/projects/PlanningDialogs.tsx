import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Select } from '@/components/ui/Select'
import { Input, Textarea } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'

import type { ProjectDetail, Stage, Task } from '../business/types'
import {
  BlockDialog,
  DependenciesDialog,
  ProgressDialog,
  TaskFormDialog,
  type TaskDialogState,
} from './TaskDialogs'
import { ProjectEstimateDialog, type EstimateTarget } from '../planning/ProjectEstimates'
import { useProjectAction } from './useProjectAction'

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
  const max = project.stages.length + (stage ? 0 : 1)
  return (
    <Dialog
      open
      onClose={onClose}
      title={stage ? `Modifier l’étape « ${stage.name} »` : 'Nouvelle étape'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button
            loading={action.isPending}
            onClick={() => {
              const pos = Number(position)
              if (!name.trim()) return setError('Le nom est obligatoire.')
              if (!Number.isInteger(pos) || pos < 1 || pos > max)
                return setError(`Position entre 1 et ${max}.`)
              action.mutate(
                {
                  name: name.trim(),
                  position: pos,
                  ...(description || stage ? { description: description.trim() || null } : {}),
                  ...(kind !== 'work' || stage ? { work_kind: kind } : {}),
                },
                {
                  onSuccess: () => {
                    notify(stage ? 'Étape modifiée.' : 'Étape ajoutée.')
                    onClose()
                  },
                  onError: (e) => setError(errorMessage(e)),
                },
              )
            }}
          >
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? (
          <p className="text-danger text-body" role="alert">
            {error}
          </p>
        ) : null}
        <Input
          label="Nom de l’étape"
          required
          maxLength={120}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Textarea
          label="Description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={2000}
        />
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
          type="number"
          min={1}
          max={max}
          value={position}
          onChange={(e) => setPosition(e.target.value)}
        />
      </div>
    </Dialog>
  )
}

export type PlanningAction =
  | { kind: 'estimate'; target: EstimateTarget }
  | { kind: 'task'; state: TaskDialogState }
  | { kind: 'progress'; task: Task; value?: number }
  | { kind: 'block'; task: Task }
  | { kind: 'deps'; task: Task }
  | { kind: 'stage'; stage: Stage | null }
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
  const canProgress = project.can_manage && project.status === 'en_cours'
  return (
    <>
      {pending?.kind === 'estimate' ? (
        <ProjectEstimateDialog project={project} target={pending.target} onClose={onClose} />
      ) : null}
      {pending?.kind === 'task' ? (
        <TaskFormDialog project={project} state={pending.state} onClose={onClose} />
      ) : null}
      {pending?.kind === 'progress' ? (
        <ProgressDialog
          project={project}
          task={pending.task}
          initial={pending.value}
          editable={canProgress && !pending.task.has_children}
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
