import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { formatDate, today } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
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
          notify(resolve ? 'Retard résolu.' : 'Retard signalé.')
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
      description="Le client le verra. Les dates et l’avancement ne changent pas."
      onClose={onClose}
      dismissible={!action.isPending}
      footer={
        <div className="flex w-full flex-col gap-2">
          <Button disabled={!valid} loading={action.isPending} onClick={() => save(false)}>
            {resolve ? 'Confirmer la résolution' : 'Enregistrer le retard'}
          </Button>
          {!resolve && project.start_date && (
            <Button variant="plain" disabled={!valid || action.isPending} onClick={() => save(true)}>
              Enregistrer et optimiser
            </Button>
          )}
        </div>
      }
    >
      <div className="flex flex-col gap-5">
        {resolve &&
          selected.map((t) => (
            <p key={t.id} className="text-footnote text-label-2 break-words">
              {selected.length > 1 && t.name + ' · '}
              {t.active_delay?.reason}
              {t.active_delay?.available_on && ' · Reprise le ' + formatDate(t.active_delay.available_on)}
            </p>
          ))}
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
                label: `${resolve ? 'Tous les retards ouverts' : 'Toutes les sous-tâches'} (${choices.length})`,
              },
              ...choices.map((t) => ({ value: t.id, label: t.name })),
            ]}
          />
        )}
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
            error={resume && resume < today() ? 'Choisissez aujourd’hui ou plus tard.' : undefined}
            hint="Facultatif."
          />
        )}
        {action.isError && <Alert>{errorMessage(action.error)}</Alert>}
      </div>
    </Dialog>
  )
}
