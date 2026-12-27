import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { formatDate, today } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { formatPercent } from '../business/labels'
import type { ProjectDetail, Stage, Task } from '../business/types'
import { useProjectAction } from '../projects/useProjectAction'

import { delayTargets } from './taskActions'

export function StageDelayDialog({
  project,
  stage,
  task,
  onClose,
  onOptimize,
}: {
  project: ProjectDetail
  stage: Stage
  task: Task
  onClose: () => void
  onOptimize: () => void
}) {
  const { notify } = useToast()
  const eligible = delayTargets(project.tasks, stage.id, task)
  const open = eligible.filter((t) => t.active_delay)
  const remaining = eligible.filter((t) => !t.active_delay)
  const [resolve, setResolve] = useState(!remaining.length)
  const [scope, setScope] = useState('all')
  const [reason, setReason] = useState('')
  const [resume, setResume] = useState('')
  const choices = resolve ? open : remaining
  const selected = choices.filter((t) => scope === 'all' || t.id === scope)
  const action = useProjectAction<{
    task_ids: string[]
    resolved: boolean
    reason: string
    available_on: string | null
  }>(project.id, (body) => ({
    path: `/projects/${project.id}/stages/${stage.id}/delay`,
    method: 'POST',
    body,
  }))
  const valid = !!reason.trim() && selected.length > 0 && (resolve || !resume || resume >= today())
  function save(optimize: boolean) {
    if (!valid || action.isPending) return
    action.mutate(
      {
        task_ids: selected.map((t) => t.id),
        resolved: resolve,
        reason: reason.trim(),
        available_on: resolve ? null : resume || null,
      },
      {
        onSuccess: () => {
          notify(resolve ? 'Retard résolu.' : 'Retard enregistré dans le journal.')
          if (optimize) onOptimize()
          else onClose()
        },
      },
    )
  }
  return (
    <Dialog
      open
      title={`${resolve ? 'Résoudre le retard' : 'Signaler un retard'} · ${task.name}`}
      description="Le client verra le signalement dans le journal. Les dates et l’avancement restent inchangés."
      onClose={onClose}
      dismissible={!action.isPending}
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="plain" disabled={action.isPending} onClick={onClose}>
            Annuler
          </Button>
          {!resolve && project.start_date && (
            <Button variant="secondary" disabled={!valid || action.isPending} onClick={() => save(true)}>
              Enregistrer et optimiser
            </Button>
          )}
          <Button disabled={!valid} loading={action.isPending} onClick={() => save(false)}>
            {resolve ? 'Confirmer la résolution' : 'Enregistrer le retard'}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="bg-surface-2 text-footnote rounded-xl p-3">
          <p>Étape · {stage.name}</p>
          <strong>{formatPercent(task.progress)} réalisés</strong>
          {task.start_date && <p>Début prévu · {formatDate(task.start_date)}</p>}
          {task.end_date && <p>Fin prévue · {formatDate(task.end_date)}</p>}
          {open.map((t) => (
            <p key={t.id} className="mt-1 break-words">
              {t.name} · {t.active_delay?.reason}
              {t.active_delay?.available_on && ' · Reprise le ' + formatDate(t.active_delay.available_on)}
            </p>
          ))}
        </div>
        {!!open.length && !!remaining.length && (
          <Select
            label="Action"
            value={resolve ? 'resolve' : 'signal'}
            options={[
              { value: 'signal', label: 'Signaler un retard' },
              { value: 'resolve', label: 'Résoudre un retard' },
            ]}
            onChange={(e) => {
              setResolve(e.target.value === 'resolve')
              setScope('all')
              setReason('')
              setResume('')
              action.reset()
            }}
          />
        )}
        {choices.length > 1 && (
          <Select
            label="Travaux concernés"
            value={scope}
            onChange={(e) => setScope(e.target.value)}
            options={[
              {
                value: 'all',
                label: resolve ? 'Tous les retards ouverts' : 'Toutes les sous-tâches disponibles',
              },
              ...choices.map((t) => ({ value: t.id, label: t.name })),
            ]}
          />
        )}
        <div className="text-footnote">
          <strong>
            {selected.length} tâche{selected.length > 1 ? 's' : ''} concernée{selected.length > 1 ? 's' : ''}
          </strong>
          <ul className="max-h-32 overflow-auto">
            {selected.map((t) => (
              <li key={t.id}>
                {t.name} · {formatPercent(t.progress)}
                {t.end_date && ' · Fin prévue le ' + formatDate(t.end_date)}
              </li>
            ))}
          </ul>
        </div>
        <Textarea
          label={resolve ? 'Motif de résolution' : 'Motif du retard'}
          required
          maxLength={1000}
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
        {!resolve && (
          <Input
            label="Reprise possible le"
            type="date"
            min={today()}
            value={resume}
            onChange={(e) => setResume(e.target.value)}
            error={
              resume && resume < today() ? 'La reprise doit être prévue à partir d’aujourd’hui.' : undefined
            }
            hint="Si la date est inconnue, vous pourrez la préciser en simulant le planning."
          />
        )}
        {action.isError && <Alert>{errorMessage(action.error)}</Alert>}
      </div>
    </Dialog>
  )
}
