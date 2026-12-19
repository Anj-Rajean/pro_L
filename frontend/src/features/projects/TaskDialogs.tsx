import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Dialog } from '@/components/ui/Dialog'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { formatDateTime } from '@/lib/format'
import { applyApiErrors, errorMessage } from '@/lib/forms'

import { formatPercent, PRIORITY_OPTIONS, statusOf, TASK_STATUS } from '../business/labels'
import { useTaskHistory, useQuote, useServices } from '../business/queries'
import type { ProjectDetail, Stage, Task } from '../business/types'
import { useProjectAction } from './useProjectAction'

const taskSchema = z
  .object({
    stage_id: z.string().min(1, 'Choisissez une étape.'),
    parent_id: z.string(),
    name: z.string().trim().min(1, 'Ce champ est obligatoire.').max(160, '160 caractères au maximum.'),
    description: z.string().max(4000, '4 000 caractères au maximum.'),
    start_date: z.string(),
    end_date: z.string(),
    duration_days: z.union([
      z.nan(),
      z
        .number()
        .min(0, '0 au minimum (jalon).')
        .max(1000, '1 000 au maximum.')
        .multipleOf(0.01, 'Deux décimales au maximum.'),
    ]),
    planned_workers: z.union([
      z.nan(),
      z.number().int('Nombre entier.').min(1, '1 au minimum.').max(500, '500 au maximum.'),
    ]),
    priority: z.string(),
    target_quantity: z.string(),
    unit: z.string(),
    work_kind: z.string(),
    quote_line_id: z.string(),
    position: z.string(),
  })
  .refine((v) => !v.start_date || !v.end_date || v.end_date >= v.start_date, {
    path: ['end_date'],
    error: 'La date de fin précède la date de début.',
  })
type TaskForm = z.infer<typeof taskSchema>
const TASK_FIELDS = [
  'stage_id',
  'parent_id',
  'name',
  'description',
  'start_date',
  'end_date',
  'duration_days',
  'planned_workers',
  'priority',
] as const

export type TaskDialogState =
  { mode: 'create'; stage: Stage; parent: Task | null } | { mode: 'edit'; task: Task }

export function TaskFormDialog({
  project,
  state,
  onClose,
}: {
  project: ProjectDetail
  state: TaskDialogState
  onClose: () => void
}) {
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const task = state.mode === 'edit' ? state.task : null
  const [importing, setImporting] = useState(false)
  const { register, handleSubmit, setError, setValue, formState } = useForm<TaskForm>({
    resolver: zodResolver(taskSchema),
    defaultValues: {
      stage_id: task?.stage_id ?? (state.mode === 'create' ? state.stage.id : ''),
      parent_id: task?.parent_id ?? (state.mode === 'create' ? (state.parent?.id ?? '') : ''),
      name: task?.name ?? '',
      description: task?.description ?? '',
      start_date: task?.start_date ?? '',
      end_date: task?.end_date ?? '',
      duration_days: task?.duration_days ?? Number.NaN,
      planned_workers: task?.planned_workers ?? Number.NaN,
      priority: task?.priority ?? 'normale',
      work_kind: task?.work_kind ?? '',
      target_quantity: task?.target_quantity?.toString() ?? '',
      unit: task?.unit ?? '',
      quote_line_id: task?.quote_line_id ?? '',
      position: task?.position.toString() ?? '',
    },
  })
  const action = useProjectAction<Record<string, unknown>>(project.id, (body) =>
    task
      ? { path: `/tasks/${task.id}`, method: 'PUT', body }
      : { path: `/projects/${project.id}/tasks`, method: 'POST', body },
  )
  const errors = formState.errors
  const parentOptions = project.tasks
    .filter((t) => t.id !== task?.id)
    .map((t) => ({ value: t.id, label: t.name }))
  const submit = handleSubmit(async (v) => {
    setGeneral(null)
    try {
      await action.mutateAsync({
        stage_id: v.stage_id,
        parent_id: v.parent_id || null,
        name: v.name,
        description: v.description.trim() || null,
        start_date: v.start_date || null,
        end_date: v.end_date || null,
        duration_days: Number.isNaN(v.duration_days) ? null : v.duration_days,
        planned_workers: Number.isNaN(v.planned_workers) ? null : v.planned_workers,
        priority: v.priority,
        work_kind: v.work_kind || null,
        quote_line_id: v.quote_line_id || null,
        target_quantity: v.target_quantity ? Number(v.target_quantity) : null,
        unit: v.unit.trim() || null,
        position: v.position ? Number(v.position) : null,
      })
      notify(task ? 'Tâche modifiée.' : 'Tâche ajoutée.')
      onClose()
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, TASK_FIELDS))
    }
  })
  const title = task
    ? `Modifier « ${task.name} »`
    : state.mode === 'create' && state.parent
      ? `Sous-tâche de « ${state.parent.name} »`
      : 'Nouvelle tâche'
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      size="side"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button type="submit" form="task-form" loading={formState.isSubmitting}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form
        id="task-form"
        data-planning-form
        onSubmit={(e) => void submit(e)}
        noValidate
        className="flex flex-col gap-4"
      >
        {general ? <Alert>{general}</Alert> : null}
        <Button variant="secondary" type="button" onClick={() => setImporting(!importing)}>
          Choisir une prestation
        </Button>
        {importing ? (
          <ServicePicker
            quoteId={project.quote_id}
            choose={(name, lineId) => {
              if (name) setValue('name', name)
              setValue('quote_line_id', lineId)
            }}
          />
        ) : null}
        <input type="hidden" {...register('quote_line_id')} />
        <Input label="Nom" required error={errors.name?.message} {...register('name')} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Étape"
            options={project.stages.map((s) => ({ value: s.id, label: s.name }))}
            error={errors.stage_id?.message}
            {...register('stage_id')}
          />
          <Select
            label="Tâche parente"
            options={parentOptions}
            placeholder="Aucune (tâche principale)"
            error={errors.parent_id?.message}
            {...register('parent_id')}
          />
          <Input label="Début" type="date" error={errors.start_date?.message} {...register('start_date')} />
          <Input label="Fin" type="date" error={errors.end_date?.message} {...register('end_date')} />
          <Input
            label="Durée (jours ouvrés)"
            type="number"
            min={0}
            max={1000}
            step="0.01"
            hint={
              task?.has_children ? 'Ignorée : la durée vient des sous-tâches.' : 'Sert au chemin critique.'
            }
            error={errors.duration_days?.message}
            {...register('duration_days', { valueAsNumber: true })}
          />
          <Input
            label="Effectif prévu"
            type="number"
            min={1}
            max={500}
            error={errors.planned_workers?.message}
            {...register('planned_workers', { valueAsNumber: true })}
          />
          <Select
            label="Nature de la tâche"
            placeholder="Selon l’étape"
            options={[
              { value: 'work', label: 'Travaux et études d’exécution' },
              { value: 'prior_study', label: 'Étude préalable déjà effectuée' },
              { value: 'reception', label: 'Réception et clôture' },
            ]}
            {...register('work_kind')}
          />
          <Input label="Position dans le groupe" type="number" min={1} max={500} {...register('position')} />
          <Input
            label="Quantité cible"
            type="number"
            min="0.001"
            step="0.001"
            {...register('target_quantity')}
          />
          <Input label="Unité" maxLength={20} {...register('unit')} />
          <Select label="Priorité" options={PRIORITY_OPTIONS} {...register('priority')} />
        </div>
        <Textarea
          label="Description"
          rows={3}
          error={errors.description?.message}
          {...register('description')}
        />
      </form>
    </Dialog>
  )
}

function ServicePicker({ quoteId, choose }: { quoteId: string; choose: (name: string, id: string) => void }) {
  const quote = useQuote(quoteId)
  const services = useServices()
  return (
    <Select
      label="Devis accepté ou catalogue"
      placeholder="Sans prestation"
      options={[
        ...(quote.data?.lines ?? []).map((l) => ({ value: l.id, label: 'Devis · ' + l.designation })),
        ...(services.data ?? []).map((s) => ({ value: s.id, label: 'Catalogue · ' + s.designation })),
      ]}
      onChange={(e) => {
        const line = quote.data?.lines.find((l) => l.id === e.target.value)
        choose(
          line?.designation ?? services.data?.find((s) => s.id === e.target.value)?.designation ?? '',
          line?.id ?? '',
        )
      }}
    />
  )
}

/** RG16 : avancement entre 0 et 100 %, chaque saisie est historisée. */
export function ProgressDialog({
  project,
  task,
  editable,
  initial,
  onClose,
}: {
  project: ProjectDetail
  task: Task
  /** Valeur proposée à l'ouverture (colonne visée dans le Kanban). */
  initial?: number | undefined
  editable: boolean
  onClose: () => void
}) {
  const { notify } = useToast()
  const history = useTaskHistory(task.id)
  const [value, setValue] = useState(String(initial ?? task.progress))
  const [observation, setObservation] = useState('')
  const [quantity, setQuantity] = useState('')
  const [verified, setVerified] = useState(false)
  const [validated, setValidated] = useState(false)
  const [source, setSource] = useState('')
  const measured = quantity !== '' && !!task.target_quantity
  const finished = measured ? Number(quantity) >= (task.target_quantity ?? Infinity) : Number(value) === 100
  const [error, setError] = useState<string | null>(null)
  const action = useProjectAction<Record<string, unknown>>(project.id, (body) => ({
    path: `/tasks/${task.id}/progress`,
    method: 'POST',
    body,
  }))
  const save = async () => {
    const progress = Number(value)
    if (value.trim() === '' || !Number.isFinite(progress) || progress < 0 || progress > 100) {
      setError('L’avancement doit être compris entre 0 et 100 %.')
      return
    }
    try {
      await action.mutateAsync({
        ...(measured
          ? { measured_quantity: Number(quantity), verified, source: source.trim() || null }
          : { progress }),
        ...(validated && finished ? { validated: true } : {}),
        observation: observation.trim() || null,
      })
      notify('Avancement enregistré.')
      onClose()
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Avancement — ${task.name}`}
      size="side"
      footer={
        editable ? (
          <>
            <Button variant="secondary" onClick={onClose}>
              Fermer
            </Button>
            <Button loading={action.isPending} onClick={() => void save()}>
              Enregistrer
            </Button>
          </>
        ) : (
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-5">
        {editable ? (
          <>
            <div className="grid gap-4 sm:grid-cols-[1fr_8rem] sm:items-end">
              <div className="flex flex-col gap-2">
                <label htmlFor="progress-range" className="text-footnote font-semibold">
                  Avancement
                </label>
                <input
                  disabled={measured}
                  id="progress-range"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Number(value) || 0}
                  onChange={(e) => setValue(e.target.value)}
                  className="accent-accent w-full"
                />
              </div>
              <Input
                disabled={measured}
                label="En %"
                type="number"
                min={0}
                max={100}
                step="0.01"
                value={value}
                error={error ?? undefined}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            {task.target_quantity ? (
              <>
                <Input
                  label={`Relevé cumulé sur ${task.target_quantity} ${task.unit}`}
                  value={quantity}
                  type="number"
                  step=".001"
                  min={0}
                  onChange={(e) => setQuantity(e.target.value)}
                  hint="Laissez vide pour saisir uniquement un pourcentage."
                />
                {measured ? (
                  <>
                    <Input
                      label="Source du relevé"
                      value={source}
                      onChange={(e) => setSource(e.target.value)}
                    />
                    <Checkbox
                      label="J’ai vérifié cette mesure sur le chantier"
                      checked={verified}
                      onChange={(e) => setVerified(e.target.checked)}
                    />
                  </>
                ) : null}
              </>
            ) : null}
            {finished ? (
              <Checkbox
                label="J’ai contrôlé et validé ces travaux"
                checked={validated}
                onChange={(e) => setValidated(e.target.checked)}
              />
            ) : null}
            <Textarea
              label="Observation"
              rows={2}
              maxLength={1000}
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
            />
          </>
        ) : null}
        <section aria-labelledby="historique-titre">
          <h3 id="historique-titre" className="text-headline mb-2 font-semibold">
            Historique
          </h3>
          {history.isPending ? (
            <p className="text-body text-label-2">Chargement…</p>
          ) : !history.data?.length ? (
            <p className="text-body text-label-2">Aucune saisie pour le moment.</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {history.data.map((h) => (
                <li key={h.id} className="border-accent/40 border-l-2 pl-3">
                  <p className="text-body font-semibold">
                    {formatPercent(h.previous_progress)} → {formatPercent(h.progress)}
                    {h.status && h.status !== h.previous_status
                      ? ` · ${statusOf(TASK_STATUS, h.status).label}`
                      : ''}
                  </p>
                  {h.measured_quantity != null ? (
                    <p>
                      {h.measured_quantity} {task.unit} ·{' '}
                      {h.verified ? 'Mesure vérifiée' : 'Mesure à vérifier'}
                    </p>
                  ) : null}
                  {h.validated ? <p>Travaux contrôlés et validés</p> : null}
                  {h.observation ? <p className="text-body text-label-2">{h.observation}</p> : null}
                  <p className="text-footnote text-label-3">
                    {formatDateTime(h.created_at)}
                    {h.author_name ? ` · ${h.author_name}` : ''}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </Dialog>
  )
}

/** RG13 : le serveur refuse toute dépendance circulaire ; l'erreur est affichée telle quelle. */
export function DependenciesDialog({
  project,
  task,
  onClose,
}: {
  project: ProjectDetail
  task: Task
  onClose: () => void
}) {
  const { notify } = useToast()
  const [selected, setSelected] = useState<Set<string>>(new Set(task.depends_on))
  const [error, setError] = useState<string | null>(null)
  const action = useProjectAction<string[]>(project.id, (ids) => ({
    path: `/tasks/${task.id}/dependencies`,
    method: 'PUT',
    body: { depends_on: ids },
  }))
  const candidates = project.tasks.filter((t) => t.id !== task.id)
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Tâches préalables à « ${task.name} »`}
      description="La tâche ne pourra avancer qu’une fois ces tâches terminées."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button
            loading={action.isPending}
            onClick={() => {
              setError(null)
              action.mutate([...selected], {
                onSuccess: () => {
                  notify('Dépendances enregistrées.')
                  onClose()
                },
                onError: (e) => setError(errorMessage(e)),
              })
            }}
          >
            Enregistrer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error ? <Alert>{error}</Alert> : null}
        {candidates.length === 0 ? (
          <p className="text-body text-label-2">Aucune autre tâche dans ce projet.</p>
        ) : (
          <fieldset className="flex max-h-80 flex-col gap-2 overflow-y-auto">
            <legend className="sr-only">Tâches préalables</legend>
            {candidates.map((t) => (
              <Checkbox
                key={t.id}
                label={t.name}
                checked={selected.has(t.id)}
                onChange={(e) => {
                  const next = new Set(selected)
                  if (e.target.checked) next.add(t.id)
                  else next.delete(t.id)
                  setSelected(next)
                }}
              />
            ))}
          </fieldset>
        )}
      </div>
    </Dialog>
  )
}

/** Signale un blocage (motif obligatoire) ou le lève ; l'historique garde les deux. */
export function BlockDialog({
  project,
  task,
  onClose,
}: {
  project: ProjectDetail
  task: Task
  onClose: () => void
}) {
  const { notify } = useToast()
  const blocked = task.status === 'bloquee'
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const action = useProjectAction<{ blocked: boolean; reason: string | null }>(project.id, (body) => ({
    path: `/tasks/${task.id}/blocked`,
    method: 'PUT',
    body,
  }))
  const save = () => {
    if (!blocked && !reason.trim()) return setError('Indiquez le motif du blocage.')
    action.mutate(
      { blocked: !blocked, reason: reason.trim() || null },
      {
        onSuccess: () => {
          notify(blocked ? 'Blocage levé.' : 'Blocage signalé.')
          onClose()
        },
        onError: (e) => setError(errorMessage(e)),
      },
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title={blocked ? `Débloquer « ${task.name} »` : `Signaler un blocage : ${task.name}`}
      description="L’avancement ne change pas. Le client voit le motif dans l’historique."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button loading={action.isPending} onClick={save}>
            {blocked ? 'Débloquer' : 'Signaler le blocage'}
          </Button>
        </>
      }
    >
      <Textarea
        label={blocked ? 'Observation (facultatif)' : 'Motif du blocage'}
        required={!blocked}
        rows={3}
        maxLength={1000}
        value={reason}
        error={error ?? undefined}
        onChange={(e) => setReason(e.target.value)}
      />
    </Dialog>
  )
}
