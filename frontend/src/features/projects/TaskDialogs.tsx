import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Dialog } from '@/components/ui/Dialog'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { formatDate, formatDateTime, localDay, today } from '@/lib/format'
import { applyApiErrors, errorMessage } from '@/lib/forms'

import { formatNumber, formatPercent, PRIORITY_OPTIONS, statusOf, TASK_STATUS } from '../business/labels'
import { useCriticalPath, useTaskHistory, useQuote, useServices } from '../business/queries'
import type { ProjectDetail, Stage, Task } from '../business/types'
import { useEstimateEligibility, type TaskEligibilityInput } from '../planning/estimateEligibility'
import { useTaskSuggestions } from '../planning/useTaskSuggestions'
import { planMeasures, quantitySource } from '../planning/estimateInputs'
import { useAiCatalog } from '../ai/queries'
import { useDraftEstimate } from '../planning/useDraftEstimate'
import { useManualFloats } from '../planning/useManualFloats'
import { taskActions } from '../planning/taskActions'
import { MoreOptions } from '../planning/MoreOptions'
import { TaskLinks, earliestStart } from './TaskLinks'
import { useProjectAction } from './useProjectAction'
import './PlanningForm.css'

const taskSchema = z.object({
  stage_id: z.string().min(1, 'Choisissez une étape.'),
  parent_id: z.string(),
  name: z.string().trim().min(1, 'Ce champ est obligatoire.').max(160, '160 caractères au maximum.'),
  description: z.string().max(4000, '4 000 caractères au maximum.'),
  start_date: z.union([
    z.literal(''),
    z.iso
      .date()
      .refine((value) => value >= '2000-01-01' && value <= '2100-12-31', 'Début attendu entre 2000 et 2100.'),
  ]),
  duration_days: z.union([
    z.nan(),
    z
      .number()
      .min(0, '0 au minimum (jalon).')
      .max(1000, '1 000 au maximum.')
      .multipleOf(0.01, 'Deux décimales au maximum.'),
  ]),
  manual_float: z
    .number()
    .min(0, 'La marge doit être positive ou nulle.')
    .max(500000, 'Marge trop élevée.')
    .multipleOf(0.01, 'Deux décimales au maximum.')
    .nullable()
    .or(z.literal('')),
  planned_workers: z.union([
    z.nan(),
    z.number().int('Nombre entier.').min(1, '1 au minimum.').max(500, '500 au maximum.'),
  ]),
  responsible_name: z.string().trim().max(120, '120 caractères au maximum.'),
  target_quantity: z.union([
    z.nan(),
    z
      .number()
      .positive('Quantité positive attendue.')
      .max(1e10, 'Quantité trop élevée.')
      .multipleOf(0.001, 'Trois décimales au maximum.'),
  ]),
  unit: z.string().trim().max(20, '20 caractères au maximum.'),
  priority: z.string(),
  quote_line_id: z.string(),
})
type TaskForm = z.infer<typeof taskSchema>
const TASK_FIELDS = [
  'stage_id',
  'parent_id',
  'name',
  'description',
  'start_date',
  'duration_days',
  'manual_float',
  'planned_workers',
  'responsible_name',
  'target_quantity',
  'unit',
  'priority',
] as const

/** Seuls champs toujours visibles ; les autres sont dans « Plus d’options ». */
const MAIN_FIELDS = ['name', 'duration_days', 'planned_workers']

export type TaskDialogState =
  { mode: 'create'; stage: Stage; parent: Task | null } | { mode: 'edit'; task: Task }

type TaskDates = { start_date: string; end_date: string }

function DateComparison({ task, start, end }: { task: Task; start: string; end: string | null | undefined }) {
  return (
    <div className="text-footnote text-label-2">
      <p>
        Avant modification · {formatDate(task.start_date)} → {formatDate(task.end_date)}
      </p>
      <p className="text-label font-medium">
        Après modification · {formatDate(start)} → {formatDate(end)}
      </p>
    </div>
  )
}

export function EndDatePreview({
  projectId,
  start,
  duration,
  existing,
  compare,
}: {
  projectId: string
  start: string
  duration: number
  existing?: Task
  compare?: { task: Task; fixedStart?: string | undefined } | undefined
}) {
  const preview = useQuery({
    queryKey: ['task-dates', projectId, start, duration],
    enabled:
      !existing &&
      !!start &&
      taskSchema.shape.start_date.safeParse(start).success &&
      Number.isFinite(duration) &&
      taskSchema.shape.duration_days.safeParse(duration).success,
    queryFn: ({ signal }) =>
      api<TaskDates>(`/projects/${projectId}/planning/preview-dates`, {
        method: 'POST',
        body: { start_date: start, duration_days: duration },
        signal,
      }),
    staleTime: Infinity,
    retry: false,
  })
  const dates = existing ?? preview.data
  return (
    <div role="status" className="text-footnote text-label-2 grid gap-1">
      {!compare && start && (
        <p>
          Début · {formatDate(dates?.start_date ?? start)}
          {!existing && dates?.start_date && dates.start_date !== start && ' (premier jour ouvré)'}
        </p>
      )}
      {compare && !preview.isFetching && !preview.isError && (
        <DateComparison
          task={compare.task}
          start={compare.fixedStart ?? dates?.start_date ?? start}
          end={dates?.end_date}
        />
      )}
      <p className="text-label font-medium">
        Fin prévue ·{' '}
        {dates?.end_date
          ? formatDate(dates.end_date)
          : !existing && preview.isFetching
            ? 'Calcul en cours…'
            : 'À planifier'}
      </p>
      {!existing && preview.isError ? (
        <p className="text-danger">Aperçu indisponible. Les dates seront calculées à l’enregistrement.</p>
      ) : compare && dates?.start_date && dates.start_date !== start ? (
        <p>Début reporté au premier jour ouvré, le {formatDate(dates.start_date)}.</p>
      ) : null}
    </div>
  )
}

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
  const path = useCriticalPath(project.id, false)
  const { floats, saveFloat } = useManualFloats(project.id)
  const initialFloat = task ? (floats[task.id] ?? null) : null
  const calculatedFloat = path.data?.tasks.find((row) => row.id === task?.id)?.total_float
  const [selected, setSelected] = useState(() => new Set(task?.depends_on))
  const [mode, setMode] = useState('duration')
  const [finish, setFinish] = useState(task?.end_date ?? '')
  const [remaining, setRemaining] = useState('')
  const parent = state.mode === 'create' ? (state.parent?.id ?? null) : state.task.parent_id
  const firstPossible = (links: Set<string>, parentId: string | null, days = task?.duration_days) => {
    const earliest = earliestStart(project.tasks, links, parentId, days === 0)
    return project.start_date && (!earliest || earliest < project.start_date) ? project.start_date : earliest
  }
  const initialStart = firstPossible(selected, parent) ?? ''
  const blocked = task?.status === 'bloquee'
  const started = !!task && (task.progress > 0 || !!task.actual_start_date)
  const lockedStart = blocked || (started && !!task.start_date)
  const [importing, setImporting] = useState(false)
  const [more, setMore] = useState(false)
  const {
    register,
    control,
    handleSubmit,
    setError: setFieldError,
    setValue,
    formState,
  } = useForm<TaskForm>({
    resolver: zodResolver(taskSchema),
    defaultValues: {
      stage_id: task?.stage_id ?? (state.mode === 'create' ? state.stage.id : ''),
      parent_id: task?.parent_id ?? (state.mode === 'create' ? (state.parent?.id ?? '') : ''),
      name: task?.name ?? '',
      description: task?.description ?? '',
      start_date: task ? (task.start_date ?? '') : initialStart,
      responsible_name: task?.responsible_name ?? '',
      target_quantity: task?.target_quantity ?? Number.NaN,
      unit: task?.unit ?? '',
      duration_days: task?.duration_days ?? Number.NaN,
      manual_float: initialFloat,
      planned_workers: task?.planned_workers ?? Number.NaN,
      priority: task?.priority ?? 'normale',
      quote_line_id: task?.quote_line_id ?? '',
    },
  })
  // Une erreur ne doit jamais rester cachée dans les options repliées.
  const reveal = (fields: string[]) => {
    if (fields.some((field) => !MAIN_FIELDS.includes(field))) setMore(true)
  }
  const setError: typeof setFieldError = (field, error, options) => {
    reveal([field])
    setFieldError(field, error, options)
  }
  const action = useProjectAction<Record<string, unknown>>(project.id, (body) =>
    task
      ? { path: `/tasks/${task.id}`, method: 'PUT', body }
      : { path: `/projects/${project.id}/tasks`, method: 'POST', body },
  )
  const errors = formState.errors
  const [start, duration, stageId, targetQuantity, unit, name, workers] = useWatch({
    control,
    name: ['start_date', 'duration_days', 'stage_id', 'target_quantity', 'unit', 'name', 'planned_workers'],
  })
  const availability = useEstimateEligibility(project)
  const aiCatalog = useAiCatalog().data
  const stageKind = project.stages.find((item) => item.id === stageId)?.work_kind ?? 'work'
  const quantity = Number.isNaN(targetQuantity) ? null : targetQuantity
  const workerCount = Number.isNaN(workers) ? null : workers
  // Le rendement saisi vaut pour cette équipe et ces travaux ; s’ils changent, il est oublié.
  const outputKey = JSON.stringify([name, stageId, unit, workerCount])
  const [output, setOutput] = useState<{ key: string; value: number | null } | null>(null)
  const dailyOutput = output?.key === outputKey ? { daily_output: output.value } : {}
  const taskInput: TaskEligibilityInput = {
    ...(task ?? {
      has_children: false,
      archive_reason: null,
      validated_at: null,
      progress: 0,
      status: 'a_faire',
      actual_start_date: null,
    }),
    work_kind: task && task.stage_id === stageId ? task.work_kind : stageKind,
    name,
    stage_id: stageId,
    target_quantity: quantity,
    unit,
    planned_workers: workerCount,
    duration_days: mode === 'duration' && Number.isFinite(duration) ? duration : null,
    ...dailyOutput,
  }
  const taskCheck = availability.task(taskInput)
  const suggestion = useTaskSuggestions({
    projectId: project.id,
    name,
    stageId,
    workerCount,
    available: availability.canCreate,
    base: taskCheck.base,
    quantity: taskCheck.base ? quantitySource(aiCatalog, taskCheck.base, project) : null,
    measures: taskCheck.base ? planMeasures(aiCatalog, taskCheck.base, project) : [],
    setDailyOutput: (value) => setOutput({ key: outputKey, value }),
    reason: taskCheck.base ? undefined : taskCheck.reason,
    duration: taskInput.duration_days,
    start,
    mode,
    finish: mode === 'finish' ? finish : '',
    measuredQuantity: task?.measured_quantity ?? null,
    accept: (field, value) => {
      if (field === 'finish_date') setFinish(String(value))
      else setValue(field, value, { shouldDirty: true, shouldValidate: true })
    },
  })
  const estimate = useDraftEstimate(
    project,
    {
      kind: 'task',
      name,
      stageId,
      workers: workerCount,
      target_quantity: quantity,
      unit,
      ...dailyOutput,
      ...(task && { id: task.id }),
    },
    onClose,
    taskCheck.enabled ? undefined : taskCheck.reason,
  )
  const parentId = useWatch({ control, name: 'parent_id' }) || null
  const minimum = firstPossible(selected, parentId, duration)
  const linksChanged =
    selected.size !== (task?.depends_on.length ?? 0) ||
    [...selected].some((id) => !task?.depends_on.includes(id))
  const onlyFloat =
    !linksChanged &&
    mode === 'duration' &&
    Object.keys(formState.dirtyFields).every((key) => key === 'manual_float')
  const dirty = formState.isDirty || linksChanged || mode !== 'duration'
  const changedDates =
    !task ||
    (task.start_date ?? '') !== start ||
    task.duration_days !== (Number.isNaN(duration) ? null : duration)
  const parentOptions = project.tasks
    .filter(
      (t) =>
        t.stage_id === stageId &&
        t.id !== task?.id &&
        (t.id === task?.parent_id || taskActions(project, t).split),
    )
    .map((t) => ({ value: t.id, label: t.name }))
  const submit = handleSubmit(
    async (v) => {
      if (estimate.calculating || formState.isSubmitting) return
      setGeneral(null)
      const quantity = Number.isNaN(v.target_quantity) ? null : v.target_quantity
      if ((quantity != null) !== !!v.unit) {
        setError(quantity == null ? 'target_quantity' : 'unit', {
          message: 'Précisez la quantité et son unité.',
        })
        return
      }
      if (
        changedDates &&
        minimum &&
        v.start_date &&
        v.start_date < minimum &&
        task?.start_date !== v.start_date
      )
        return setError('start_date', { message: 'Début possible dès le ' + formatDate(minimum) + '.' })
      if (mode === 'finish' && started && finish && finish < today())
        return setGeneral('La fin prévue doit être aujourd’hui ou plus tard.')
      if (mode !== 'duration' && !v.start_date)
        return setError('start_date', { message: 'Indiquez un début prévu.' })
      if (mode === 'finish' && (!finish || finish < v.start_date))
        return setGeneral('Choisissez une fin prévue à partir du début.')
      if (
        mode === 'remaining' &&
        (!Number.isInteger(Number(remaining)) || Number(remaining) < 1 || Number(remaining) > 1000)
      )
        return setGeneral('Indiquez de 1 à 1 000 jours ouvrés restants.')
      try {
        const manualFloat = v.manual_float === '' ? null : v.manual_float
        if (task && onlyFloat && manualFloat !== initialFloat) {
          if (!saveFloat(task.id, manualFloat))
            return setGeneral('Impossible de conserver la marge sur ce navigateur.')
          notify(manualFloat === null ? 'Repère personnel retiré.' : 'Repère personnel enregistré.')
          return await estimate.finish(project)
        }
        if (estimate.ready && task && !dirty) return await estimate.finish(project)
        const updated = await action.mutateAsync({
          stage_id: v.stage_id,
          parent_id: v.parent_id || null,
          name: v.name,
          description: v.description.trim() || null,
          ...(linksChanged && { depends_on: [...selected] }),
          ...(v.responsible_name !== (task?.responsible_name ?? '') && {
            responsible_name: v.responsible_name || null,
          }),
          ...((quantity !== (task?.target_quantity ?? null) || v.unit !== (task?.unit ?? '')) && {
            target_quantity: quantity,
            unit: v.unit || null,
          }),
          ...(!task?.has_children &&
            (changedDates || mode !== 'duration') && {
              start_date: v.start_date || null,
              ...(mode === 'finish'
                ? { finish_by: finish }
                : mode === 'remaining'
                  ? { remaining_days: Number(remaining) }
                  : { duration_days: Number.isNaN(v.duration_days) ? null : v.duration_days }),
            }),
          planned_workers: Number.isNaN(v.planned_workers) ? null : v.planned_workers,
          priority: v.priority,
          quote_line_id: v.quote_line_id || null,
        })
        if (manualFloat !== initialFloat) {
          const created = updated.tasks.filter(
            (t) =>
              t.name === v.name &&
              t.stage_id === v.stage_id &&
              t.parent_id === (v.parent_id || null) &&
              !project.tasks.some((old) => old.id === t.id),
          )
          const id = task?.id ?? (created.length === 1 ? created[0]?.id : undefined)
          if (!id || !saveFloat(id, manualFloat)) {
            notify('Tâche enregistrée, mais la marge locale n’a pas pu être conservée.', 'error')
            return await estimate.finish(updated)
          }
        }
        const saved = task && updated.tasks.find((t) => t.id === task.id)
        if (task && saved && (task.start_date !== saved.start_date || task.end_date !== saved.end_date)) {
          notify(
            `Avant · ${formatDate(task.start_date)} → ${formatDate(task.end_date)}. Après · ${formatDate(saved.start_date)} → ${formatDate(saved.end_date)}.`,
          )
        } else notify(task ? 'Tâche modifiée.' : 'Tâche ajoutée.')
        await estimate.finish(updated)
      } catch (error) {
        setGeneral(
          applyApiErrors(
            error,
            setError,
            task ? TASK_FIELDS : TASK_FIELDS.filter((field) => field !== 'stage_id' && field !== 'parent_id'),
          ),
        )
      }
    },
    (invalid) => reveal(Object.keys(invalid)),
  )
  if (estimate.review) return estimate.review
  const title =
    state.mode === 'edit'
      ? `Modifier « ${state.task.name} »`
      : state.parent
        ? `Sous-tâche de « ${state.parent.name} »`
        : `Nouvelle tâche dans « ${state.stage.name} »`
  return (
    <Dialog
      open
      onClose={onClose}
      title={title}
      size="md"
      className="planning-dialog"
      footer={
        <>
          <Button type="submit" form="task-form" loading={formState.isSubmitting || estimate.calculating}>
            {estimate.ready ? 'Enregistrer et examiner' : 'Enregistrer'}
          </Button>
        </>
      }
    >
      <form
        id="task-form"
        data-planning-form
        onSubmit={(e) => void submit(e)}
        noValidate
        className="planning-form @container flex flex-col gap-6"
      >
        {general ? <Alert>{general}</Alert> : null}
        <div className="grid gap-5">
          <Input
            label="Nom"
            required
            error={errors.name?.message}
            {...register('name')}
            action={
              <button
                type="button"
                className="text-accent text-footnote hover:text-accent-hover py-1.5 font-medium"
                aria-expanded={importing}
                onClick={() => setImporting(!importing)}
              >
                Choisir une prestation
              </button>
            }
          />
          {importing ? (
            <ServicePicker
              quoteId={project.quote_id}
              choose={(name, lineId) => {
                if (name) setValue('name', name, { shouldDirty: true })
                setValue('quote_line_id', lineId, { shouldDirty: true })
              }}
            />
          ) : null}
          <input type="hidden" {...register('quote_line_id')} />
          <div className="grid gap-x-4 gap-y-5 @min-[25rem]:grid-cols-2">
            {!task?.has_children && mode === 'duration' && (
              <Input
                key="duration"
                label="Durée (jours ouvrés)"
                readOnly={blocked}
                {...suggestion('duration_days')}
                type="number"
                min={0}
                max={1000}
                step="0.01"
                hint="0 pour un jalon."
                error={errors.duration_days?.message}
                {...register('duration_days', { valueAsNumber: true })}
              />
            )}
            <Input
              label="Effectif prévu"
              {...suggestion('planned_workers')}
              type="number"
              min={1}
              max={500}
              error={errors.planned_workers?.message}
              {...register('planned_workers', { valueAsNumber: true })}
            />
          </div>
          {blocked && <p className="text-footnote text-label-2">Levez le blocage pour modifier les dates.</p>}
          {task?.has_children ? (
            <p className="text-footnote text-label-2">Ses dates suivent celles des sous-tâches.</p>
          ) : (
            <>
              {mode === 'finish' && task && <DateComparison task={task} start={start} end={finish} />}
              {mode !== 'finish' && (
                <EndDatePreview
                  compare={
                    task && (changedDates || mode === 'remaining')
                      ? { task, fixedStart: mode === 'remaining' ? start : undefined }
                      : undefined
                  }
                  projectId={project.id}
                  start={mode === 'remaining' && start < today() ? today() : start}
                  duration={mode === 'remaining' ? (remaining ? Number(remaining) : Number.NaN) : duration}
                  existing={mode === 'duration' && !changedDates ? task : undefined}
                />
              )}
            </>
          )}
        </div>
        <MoreOptions open={more} onToggle={() => setMore(!more)}>
          <div className="grid gap-5">
            <details className="group">
              <summary>
                Tâches préalables ({selected.size})
                <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
              </summary>
              <div className="mt-3">
                <TaskLinks
                  task={task}
                  tasks={project.tasks}
                  parent={parentId}
                  selected={selected}
                  onChange={(next) => {
                    setSelected(next)
                    const limit = firstPossible(next, parentId, duration)
                    if (!task?.has_children && !lockedStart) {
                      const first = limit ?? project.start_date ?? ''
                      if (!start || start === (minimum ?? initialStart) || (limit && start < limit))
                        setValue('start_date', first, { shouldDirty: true })
                    }
                  }}
                />
              </div>
            </details>
            {!task?.has_children && (
              <>
                <div className="grid gap-x-4 gap-y-5 @min-[25rem]:grid-cols-2">
                  <Input
                    label="Début"
                    readOnly={lockedStart}
                    type="date"
                    min={minimum ?? '2000-01-01'}
                    max="2100-12-31"
                    error={errors.start_date?.message}
                    {...register('start_date')}
                  />
                  <Select
                    label="Calcul du calendrier"
                    disabled={blocked}
                    value={mode}
                    onChange={(e) => {
                      setMode(e.target.value)
                      setValue('duration_days', task?.duration_days ?? Number.NaN)
                    }}
                    options={[
                      { value: 'duration', label: 'Début et durée totale' },
                      { value: 'finish', label: 'Début et fin prévue' },
                      ...(task && task.progress > 0 && task.progress < 100
                        ? [{ value: 'remaining', label: 'Jours restants à partir d’aujourd’hui' }]
                        : []),
                    ]}
                  />
                  {mode === 'finish' && (
                    <Input
                      key="finish"
                      label="Fin prévue"
                      {...suggestion('finish_date')}
                      type="date"
                      min={started && start < today() ? today() : start || '2000-01-01'}
                      max="2100-12-31"
                      value={finish}
                      onChange={(e) => setFinish(e.target.value)}
                      hint="Un jour ouvré. La durée s’ajuste."
                    />
                  )}
                  {mode === 'remaining' && (
                    <Input
                      key="remaining"
                      label="Jours ouvrés restants"
                      type="number"
                      min={1}
                      max={1000}
                      value={remaining}
                      onChange={(e) => setRemaining(e.target.value)}
                    />
                  )}
                </div>
                {lockedStart && !blocked && (
                  <p className="text-footnote text-label-2">
                    Les travaux ont commencé : le début ne change plus.
                  </p>
                )}
              </>
            )}
            {(task || selected.size > 0) && (
              <p className="text-footnote text-label-2">
                Les tâches liées qui n’ont pas commencé peuvent être décalées.
              </p>
            )}
            {!task?.has_children && (
              <>
                <div className="grid gap-x-4 gap-y-5 @min-[25rem]:grid-cols-2">
                  <Input
                    label="Quantité prévue"
                    {...suggestion('target_quantity')}
                    type="number"
                    min={task?.measured_quantity ?? 0.001}
                    step="0.001"
                    error={errors.target_quantity?.message}
                    {...register('target_quantity', { valueAsNumber: true })}
                  />
                  <Input
                    label="Unité de mesure"
                    {...suggestion('unit')}
                    placeholder="m², m³, kg…"
                    readOnly={task?.measured_quantity != null}
                    error={errors.unit?.message}
                    {...register('unit')}
                  />
                </div>
                {task?.measured_quantity != null && (
                  <p className="text-footnote text-label-2">
                    Déjà réalisé · {task.measured_quantity} {task.unit}. Ce relevé ne change pas.
                  </p>
                )}
              </>
            )}
            <div className="grid gap-x-4 gap-y-5 @min-[25rem]:grid-cols-2">
              <Select label="Priorité" options={PRIORITY_OPTIONS} {...register('priority')} />
              <Input
                label="Responsable sur le chantier"
                placeholder={project.engineer.first_name + ' ' + project.engineer.last_name}
                error={errors.responsible_name?.message}
                {...register('responsible_name')}
              />
            </div>
            <Controller
              control={control}
              name="manual_float"
              render={({ field }) => (
                <Input
                  {...field}
                  label="Repère personnel (jours ouvrés)"
                  type="number"
                  min={0}
                  step="0.01"
                  placeholder="Aucun"
                  value={field.value ?? ''}
                  onChange={(e) => field.onChange(e.target.value === '' ? '' : e.target.valueAsNumber)}
                  error={errors.manual_float?.message}
                  action={
                    field.value !== null && (
                      <button
                        type="button"
                        className="text-accent text-footnote font-medium"
                        onClick={() => field.onChange(null)}
                      >
                        Retirer
                      </button>
                    )
                  }
                  hint={
                    <>
                      {calculatedFloat != null
                        ? `Marge calculée : ${formatNumber(calculatedFloat)} j.`
                        : 'La marge apparaîtra quand toutes les durées seront remplies.'}{' '}
                      Votre repère reste sur ce navigateur et ne change pas la marge.
                    </>
                  }
                />
              )}
            />
            <Textarea
              label="Description"
              rows={2}
              error={errors.description?.message}
              {...register('description')}
            />
            {task && taskActions(project, task).pending && (
              <details className="group">
                <summary>
                  Déplacer la tâche
                  <ChevronDown aria-hidden="true" className="size-4 group-open:rotate-180" />
                </summary>
                <div className="mt-3 grid gap-x-4 gap-y-5 @min-[25rem]:grid-cols-2">
                  <Select
                    label="Étape"
                    disabled={task.has_children}
                    options={project.stages.map((s) => ({ value: s.id, label: s.name }))}
                    error={errors.stage_id?.message}
                    {...register('stage_id', { onChange: () => setValue('parent_id', '') })}
                  />
                  <Select
                    label="Tâche parente"
                    options={parentOptions}
                    placeholder="Aucune (tâche principale)"
                    error={errors.parent_id?.message}
                    {...register('parent_id')}
                  />
                </div>
              </details>
            )}
          </div>
        </MoreOptions>
      </form>
      {/* Une estimation impossible ne s'explique qu'à côté des champs qui la débloquent. */}
      {taskCheck.enabled || more ? estimate.panel : null}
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
  /** Valeur proposée à l'ouverture (colonne visée dans le Kanban) ; `null` : à saisir. */
  initial?: number | null | undefined
  editable: boolean
  onClose: () => void
}) {
  const { notify } = useToast()
  const history = useTaskHistory(task.id)
  const delayed = history.data?.find((entry) => entry.delay != null)?.delay === true
  const [toggleDelay, setToggleDelay] = useState(false)
  const [value, setValue] = useState(initial === null ? '' : String(initial ?? task.progress))
  const [observation, setObservation] = useState('')
  const [observedOn, setObservedOn] = useState(today())
  const [editDate, setEditDate] = useState(false)
  const [showHistory, setShowHistory] = useState(!editable)
  const earliestObservation = [
    project.actual_start_date,
    ...(history.data ?? []).map((entry) => entry.observed_on),
  ]
    .filter((day): day is string => !!day)
    .sort()
    .at(-1)
  const [quantity, setQuantity] = useState('')
  const [verified, setVerified] = useState(false)
  const [validated, setValidated] = useState(false)
  const [source, setSource] = useState('')
  const measured = quantity !== '' && !!task.target_quantity
  const target = task.target_quantity
  const nextProgress =
    measured && target
      ? Number(quantity) >= target
        ? 100
        : Math.min(99.99, Math.round((Number(quantity) * 10000) / target) / 100)
      : Number(value)
  const finished = nextProgress === 100
  const delta =
    (measured || value !== '') && nextProgress >= 0 && nextProgress <= 100
      ? Math.round((nextProgress - task.progress) * 100) / 100
      : null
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
    if (!observedOn || observedOn > today() || (earliestObservation && observedOn < earliestObservation)) {
      setError(
        observedOn > today()
          ? 'La date du constat est dans le futur.'
          : 'La date du constat est avant le début des travaux ou le dernier relevé.',
      )
      return
    }
    if (toggleDelay && !finished && !observation.trim()) {
      setError('Dites pourquoi, ou comment le retard est résolu.')
      return
    }
    if (!measured && progress === task.progress && !observation.trim() && !(validated && finished)) {
      setError(
        finished
          ? 'Confirmez que vous avez contrôlé les travaux, ou corrigez l’avancement.'
          : 'Changez l’avancement ou écrivez une observation.',
      )
      return
    }
    try {
      await action.mutateAsync({
        ...(measured
          ? { measured_quantity: Number(quantity), verified, source: source.trim() || null }
          : { progress }),
        ...(toggleDelay && !finished ? { delay: !delayed } : {}),
        ...(validated && finished ? { validated: true } : {}),
        observation: observation.trim() || null,
        ...(observedOn !== today() ? { observed_on: observedOn } : {}),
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
      className="planning-dialog [&>div>div]:flex-1 [&>div>footer]:shrink-0"
      footer={
        editable ? (
          <>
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
      <div className="planning-form flex flex-col gap-5">
        {editable ? (
          <>
            <div className="grid grid-cols-[1fr_7rem] items-end gap-4">
              <div className="flex flex-col gap-2">
                <label htmlFor="progress-range" className="sr-only">
                  Nouvel avancement
                </label>
                <input
                  disabled={measured}
                  id="progress-range"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={nextProgress || 0}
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
                value={measured ? nextProgress : value}
                error={error ?? undefined}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>
            <p aria-live="polite" className="text-footnote text-label-2 tabular-nums">
              {delta ? (
                <>
                  Avant : {formatPercent(task.progress)} ·{' '}
                  <span className="text-label font-medium">
                    {`${delta > 0 ? '+' : ''}${formatNumber(delta)} ${Math.abs(delta) > 1 ? 'points' : 'point'}`}
                  </span>
                </>
              ) : null}
            </p>
            {task.target_quantity ? (
              <>
                <Input
                  label={`Relevé cumulé sur ${task.target_quantity} ${task.unit}`}
                  value={quantity}
                  type="number"
                  step=".001"
                  min={0}
                  onChange={(e) => setQuantity(e.target.value)}
                  hint="Laissez vide si vous n’avez qu’un pourcentage."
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
            {!finished && history.data && (
              <Checkbox
                label={
                  delayed ? 'Marquer le retard comme résolu' : 'Signaler un retard sans bloquer les travaux'
                }
                checked={toggleDelay}
                onChange={(e) => setToggleDelay(e.target.checked)}
              />
            )}
            {finished && delayed && <p>À 100 %, le retard signalé est clos.</p>}
            <Textarea
              label={
                toggleDelay && !finished
                  ? delayed
                    ? 'Résolution du retard'
                    : 'Motif du retard'
                  : 'Observation'
              }
              rows={2}
              maxLength={1000}
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
            />
            {editDate ? (
              <Input
                label="Date du constat"
                type="date"
                required
                min={earliestObservation}
                max={today()}
                value={observedOn}
                onChange={(e) => setObservedOn(e.target.value)}
                hint={observedOn !== today() ? 'Constat saisi après coup.' : undefined}
              />
            ) : (
              <p className="text-footnote text-label-2 flex min-h-11 items-center justify-between gap-3">
                Constaté aujourd’hui
                <Button variant="plain" size="sm" onClick={() => setEditDate(true)}>
                  Modifier la date
                </Button>
              </p>
            )}
          </>
        ) : null}
        <MoreOptions title="Historique" open={showHistory} onToggle={() => setShowHistory(!showHistory)}>
          {history.isPending ? (
            <p className="text-body text-label-2">Chargement…</p>
          ) : !history.data?.length ? (
            <p className="text-body text-label-2">Rien pour l’instant.</p>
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
                  {h.delay != null && <p>{h.delay ? 'Retard signalé' : 'Retard résolu'}</p>}
                  {h.available_on && <p>Reprise possible le {formatDate(h.available_on)}</p>}
                  {h.validated ? <p>Travaux contrôlés et validés</p> : null}
                  {h.observation ? <p className="text-body text-label-2">{h.observation}</p> : null}
                  <p className="text-footnote text-label-3">
                    {h.observed_on && h.observed_on !== localDay(h.created_at)
                      ? `Constat du ${formatDate(h.observed_on)}, saisi le `
                      : ''}
                    {formatDateTime(h.created_at)}
                    {h.author_name ? ` · ${h.author_name}` : ''}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </MoreOptions>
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
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Tâches préalables à « ${task.name} »`}
      description="Elles doivent être terminées avant que celle-ci avance."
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
        <TaskLinks
          task={task}
          parent={task.parent_id}
          tasks={project.tasks}
          selected={selected}
          onChange={setSelected}
        />
        <p className="text-footnote text-label-2">
          Les tâches qui n’ont pas commencé seront décalées si leurs dates ne conviennent plus.
        </p>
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
      title={blocked ? `Lever le blocage : ${task.name}` : `Signaler un blocage : ${task.name}`}
      description="L’avancement ne change pas. Le client verra le motif."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button loading={action.isPending} onClick={save}>
            {blocked ? 'Lever le blocage' : 'Signaler un blocage'}
          </Button>
        </>
      }
    >
      <Textarea
        label={blocked ? 'Résolution du blocage (facultatif)' : 'Motif du blocage'}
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
