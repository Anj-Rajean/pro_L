import { AlertTriangle, GitBranch, ListPlus, Pencil, Plus, Trash2, TrendingUp } from 'lucide-react'
import { useState } from 'react'

import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { EmptyState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { formatNumber, formatPercent, TASK_STATUS } from '../business/labels'
import { ProgressBar, StatusBadge } from '../business/StatusBadge'
import type { ProjectDetail, Stage, Task } from '../business/types'
import { DependenciesDialog, ProgressDialog, TaskFormDialog, type TaskDialogState } from './TaskDialogs'
import { taskTree } from './taskTree'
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
  const [position, setPosition] = useState(String(stage?.position ?? project.stages.length + 1))
  const [error, setError] = useState<string | null>(null)
  const action = useProjectAction<{ name: string; position: number }>(project.id, (body) =>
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
                { name: name.trim(), position: pos },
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

type Pending =
  | { kind: 'task'; state: TaskDialogState }
  | { kind: 'progress'; task: Task }
  | { kind: 'deps'; task: Task }
  | { kind: 'stage'; stage: Stage | null }
  | { kind: 'delete-task'; task: Task }
  | { kind: 'delete-stage'; stage: Stage }

export function PlanningSection({ project }: { project: ProjectDetail }) {
  const { notify } = useToast()
  const [pending, setPending] = useState<Pending | null>(null)
  const manage = project.can_manage
  const canProgress = manage && project.status === 'en_cours'
  const names = new Map(project.tasks.map((t) => [t.id, t.name]))
  const del = useProjectAction<{ path: string }>(project.id, ({ path }) => ({ path, method: 'DELETE' }))
  const close = () => setPending(null)

  return (
    <SettingsSection
      padded
      title="Planning et avancement"
      description="Étapes, tâches et sous-tâches. L’avancement d’une tâche découpée est la moyenne de ses sous-tâches."
    >
      <div className="flex flex-col gap-6">
        {project.stages.length === 0 ? (
          <EmptyState
            title="Aucune étape"
            description={
              manage
                ? 'Ajoutez des étapes, ou faites proposer un planning par le module de prédiction.'
                : 'Le planning n’est pas encore établi.'
            }
          />
        ) : (
          project.stages.map((stage) => {
            const rows = taskTree(project.tasks, stage.id)
            return (
              <section key={stage.id} aria-labelledby={`etape-${stage.id}`} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 id={`etape-${stage.id}`} className="text-headline font-semibold">
                    {stage.position}. {stage.name}
                    <span className="text-label-2 ml-2 font-normal">{formatPercent(stage.progress)}</span>
                  </h3>
                  {manage ? (
                    <div className="flex flex-wrap gap-1">
                      <Button
                        size="sm"
                        variant="plain"
                        icon={<Plus className="size-4" aria-hidden="true" />}
                        onClick={() =>
                          setPending({ kind: 'task', state: { mode: 'create', stage, parent: null } })
                        }
                      >
                        Tâche
                      </Button>
                      <Button
                        size="sm"
                        variant="plain"
                        icon={<Pencil className="size-4" aria-hidden="true" />}
                        aria-label={`Modifier l’étape ${stage.name}`}
                        onClick={() => setPending({ kind: 'stage', stage })}
                      />
                      <Button
                        size="sm"
                        variant="destructive-plain"
                        icon={<Trash2 className="size-4" aria-hidden="true" />}
                        aria-label={`Supprimer l’étape ${stage.name}`}
                        onClick={() => setPending({ kind: 'delete-stage', stage })}
                      />
                    </div>
                  ) : null}
                </div>
                <ProgressBar value={stage.progress} label={`Avancement de l’étape ${stage.name}`} />
                {rows.length === 0 ? (
                  <p className="text-body text-label-2">Aucune tâche.</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {rows.map(({ task, depth }) => (
                      <li
                        key={task.id}
                        className={cn(
                          'rounded-control border-separator flex flex-col gap-2 border p-3',
                          depth === 1 && 'ml-4 sm:ml-8',
                          depth >= 2 && 'ml-8 sm:ml-16',
                        )}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-body font-semibold">{task.name}</p>
                            <p className="text-footnote text-label-2">
                              {task.start_date
                                ? `${formatDate(task.start_date)} → ${formatDate(task.end_date)}`
                                : 'Dates non planifiées'}
                              {task.duration_days !== null && !task.has_children
                                ? ` · ${formatNumber(task.duration_days)} j ouvrés`
                                : ''}
                              {task.planned_workers ? ` · ${task.planned_workers} ouvrier(s)` : ''}
                              {task.photo_count ? ` · ${task.photo_count} photo(s)` : ''}
                            </p>
                            {task.depends_on.length ? (
                              <p className="text-footnote text-label-2">
                                Après : {task.depends_on.map((id) => names.get(id) ?? '?').join(', ')}
                              </p>
                            ) : null}
                          </div>
                          <div className="flex items-center gap-2">
                            {task.is_late ? (
                              <Badge tone="danger">
                                <AlertTriangle className="size-3.5" aria-hidden="true" /> En retard
                              </Badge>
                            ) : null}
                            <StatusBadge map={TASK_STATUS} status={task.status} />
                          </div>
                        </div>
                        <div className="flex items-center gap-3">
                          <ProgressBar value={task.progress} label={`Avancement de ${task.name}`} />
                          <span className="text-footnote w-12 shrink-0 text-right tabular-nums">
                            {formatPercent(task.progress)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <Button
                            size="sm"
                            variant="plain"
                            icon={<TrendingUp className="size-4" aria-hidden="true" />}
                            aria-label={`${canProgress && !task.has_children ? 'Saisir l’avancement' : 'Historique'} de ${task.name}`}
                            onClick={() => setPending({ kind: 'progress', task })}
                          >
                            {canProgress && !task.has_children ? 'Saisir l’avancement' : 'Historique'}
                          </Button>
                          {manage ? (
                            <>
                              <Button
                                size="sm"
                                variant="plain"
                                icon={<GitBranch className="size-4" aria-hidden="true" />}
                                aria-label={`Dépendances de ${task.name}`}
                                onClick={() => setPending({ kind: 'deps', task })}
                              >
                                Dépendances
                              </Button>
                              {depth < 2 ? (
                                <Button
                                  size="sm"
                                  variant="plain"
                                  icon={<ListPlus className="size-4" aria-hidden="true" />}
                                  aria-label={`Sous-tâche de ${task.name}`}
                                  onClick={() =>
                                    setPending({
                                      kind: 'task',
                                      state: { mode: 'create', stage, parent: task },
                                    })
                                  }
                                >
                                  Sous-tâche
                                </Button>
                              ) : null}
                              <Button
                                size="sm"
                                variant="plain"
                                icon={<Pencil className="size-4" aria-hidden="true" />}
                                aria-label={`Modifier la tâche ${task.name}`}
                                onClick={() => setPending({ kind: 'task', state: { mode: 'edit', task } })}
                              />
                              <Button
                                size="sm"
                                variant="destructive-plain"
                                icon={<Trash2 className="size-4" aria-hidden="true" />}
                                aria-label={`Supprimer la tâche ${task.name}`}
                                onClick={() => setPending({ kind: 'delete-task', task })}
                              />
                            </>
                          ) : null}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )
          })
        )}
        {manage ? (
          <div>
            <Button
              variant="secondary"
              icon={<Plus className="size-4" aria-hidden="true" />}
              onClick={() => setPending({ kind: 'stage', stage: null })}
            >
              Ajouter une étape
            </Button>
          </div>
        ) : null}
      </div>
      {pending?.kind === 'task' ? (
        <TaskFormDialog project={project} state={pending.state} onClose={close} />
      ) : null}
      {pending?.kind === 'progress' ? (
        <ProgressDialog
          project={project}
          task={pending.task}
          editable={canProgress && !pending.task.has_children}
          onClose={close}
        />
      ) : null}
      {pending?.kind === 'deps' ? (
        <DependenciesDialog project={project} task={pending.task} onClose={close} />
      ) : null}
      {pending?.kind === 'stage' ? (
        <StageDialog project={project} stage={pending.stage} onClose={close} />
      ) : null}
      <ConfirmDialog
        open={pending?.kind === 'delete-task' || pending?.kind === 'delete-stage'}
        title={
          pending?.kind === 'delete-stage'
            ? 'Supprimer cette étape et ses tâches ?'
            : 'Supprimer cette tâche et ses sous-tâches ?'
        }
        description="Impossible si des tâches ont déjà commencé."
        confirmLabel="Supprimer"
        destructive
        onClose={close}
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
          close()
        }}
      />
    </SettingsSection>
  )
}
