import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, History, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert, ErrorState } from '@/components/ui/States'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { fold } from '@/lib/text'
import { errorMessage } from '@/lib/forms'
import { formatDate, formatDateTime } from '@/lib/format'
import { formatNumber } from '../business/labels'
import { useDemand } from '../business/queries'
import type { ProjectDetail } from '../business/types'
import { useAiCatalog } from '../ai/queries'
import { AiMaterialsTable, AiNotices } from '../ai/AiResultParts'
import type { AiTaskResult, AiStageResult } from '../ai/types'
import { useProjectAction } from '../projects/useProjectAction'
import { TaskTool, StageTool } from './EstimateForms'
import { estimateKey, useEstimateAccess, useEstimates } from './useEstimates'

export interface ProjectEstimate {
  id: string
  kind: 'task' | 'stage'
  task_id: string | null
  stage_id: string | null
  target_name: string
  parameters: Record<string, string | number | null>
  result: AiTaskResult | AiStageResult
  model_version: string
  status: 'proposed' | 'applied'
  created_at: string
  applied_at: string | null
  retained: {
    duration_days?: number | null
    planned_workers?: number | null
    materials?: { code: string; quantity: number }[]
  } | null
}
export type EstimateTarget = { kind: 'task' | 'stage'; id: string }
/** Les résultats préparatoires restent dans le dossier de l’ingénieur ; le client voit les valeurs validées. */
export function ProjectEstimatesSection({
  project,
  onOpen,
}: {
  project: ProjectDetail
  onOpen: (target: EstimateTarget) => void
}) {
  if (!useEstimateAccess(project).readable) return null
  return <EstimateHistory project={project} onOpen={onOpen} />
}
function EstimateHistory({
  project,
  onOpen,
}: {
  project: ProjectDetail
  onOpen: (target: EstimateTarget) => void
}) {
  const q = useEstimates(project.id)
  const { writable } = useEstimateAccess(project)
  const [review, setReview] = useState<ProjectEstimate | null>(null)
  const [target, setTarget] = useState('')
  const options = [
    ...project.tasks
      .filter((t) => !t.has_children && !t.archive_reason)
      .map((t) => ({ value: `task:${t.id}`, label: `Tâche · ${t.name}` })),
    ...project.stages.map((s) => ({ value: `stage:${s.id}`, label: `Étape · ${s.name}` })),
  ]
  return (
    <SettingsSection
      padded
      title="Estimations des tâches et étapes"
      description="Estimez la durée d’une étape ou les besoins en main-d’œuvre et en matériaux d’une tâche."
    >
      <div className="flex flex-col gap-4">
        {writable && !options.length && (
          <Alert tone="info">Ajoutez une étape ou une tâche pour préparer votre première estimation.</Alert>
        )}
        {writable && options.length > 0 ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Select
              className="min-w-0 flex-1"
              label="Tâche ou étape à estimer"
              placeholder="Choisir dans ce projet"
              options={options}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
            <Button
              className="h-auto! min-h-11 py-2 whitespace-normal!"
              icon={<Sparkles size={16} aria-hidden="true" />}
              disabled={!target}
              onClick={() => {
                const [kind, id] = target.split(':')
                if (id && (kind === 'task' || kind === 'stage')) onOpen({ kind, id })
              }}
            >
              Estimer avec les modèles
            </Button>
          </div>
        ) : null}
        {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
        {q.isPending && <PageSkeleton />}
        {q.data?.length === 0 && (
          <p className="text-footnote text-label-2">Aucune estimation enregistrée pour ce projet.</p>
        )}
        {q.data?.length ? (
          <div className="border-separator border-t pt-4">
            <h3 className="text-body flex items-center gap-2 font-semibold">
              <History className="text-accent size-4" aria-hidden="true" />
              Historique des estimations ({q.data.length})
            </h3>
            <ul className="divide-separator mt-2 divide-y">
              {q.data.map((e) => (
                <li
                  key={e.id}
                  className="grid grid-cols-[1fr_auto] items-center gap-3 py-3 sm:grid-cols-[1fr_7rem_7rem_auto]"
                >
                  <div className="min-w-0 wrap-anywhere">
                    <p className="font-semibold">{e.target_name}</p>
                    <p className="text-footnote text-label-2">
                      {e.kind === 'stage' ? 'Étape' : 'Tâche'} · {formatDateTime(e.created_at)}
                    </p>
                  </div>
                  <span className="text-body text-right font-semibold tabular-nums sm:text-left">
                    {formatNumber(e.result.duration_days)} j
                  </span>
                  <EstimateStatus estimate={e} />
                  <Button
                    size="sm"
                    variant="secondary"
                    className="max-sm:col-span-full"
                    onClick={() => setReview(e)}
                  >
                    Consulter l’estimation
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      {review ? (
        <ProjectEstimateDialog project={project} initial={review} onClose={() => setReview(null)} />
      ) : null}
    </SettingsSection>
  )
}

function EstimateStatus({ estimate }: { estimate: ProjectEstimate }) {
  if (estimate.kind === 'stage')
    return (
      <Badge className="w-fit" tone="info">
        Comparaison
      </Badge>
    )
  return estimate.status === 'applied' ? (
    <Badge className="w-fit" tone="success">
      Appliquée
    </Badge>
  ) : (
    <Badge className="w-fit" tone="warning">
      À examiner
    </Badge>
  )
}

export function ProjectEstimateDialog({
  project,
  target,
  initial,
  onClose,
}: {
  project: ProjectDetail
  target?: EstimateTarget
  initial?: ProjectEstimate
  onClose: () => void
}) {
  const catalog = useAiCatalog()
  const demand = useDemand(project.request_id)
  const history = useEstimates(project.id)
  const qc = useQueryClient()
  const access = useEstimateAccess(project)
  const [record, setRecord] = useState<ProjectEstimate | null>(initial ?? null)
  const [editing, setEditing] = useState(false)
  const selected =
    target ??
    (initial
      ? {
          kind: initial.kind,
          id: initial.kind === 'task' ? (initial.task_id ?? '') : (initial.stage_id ?? ''),
        }
      : undefined)
  const task = project.tasks.find((t) => t.id === selected?.id)
  const stage = project.stages.find((s) => s.id === (task?.stage_id ?? selected?.id))
  const selectedKind = selected?.kind
  const selectedId = selected?.id
  const latest = history.data?.find(
    (e) => e.kind === selectedKind && (selectedKind === 'task' ? e.task_id : e.stage_id) === selectedId,
  )
  const remembered = record ?? latest
  const defaults: Record<string, string> = {}
  for (const [key, value] of Object.entries(remembered?.parameters ?? {}))
    if (value !== null) defaults[key] = String(value)
  const match = (options: Record<string, string> = {}, name = '') => {
    const matches = Object.entries(options).filter(([, label]) =>
      [label, label.split(/[(/]/)[0] ?? ''].some((part) => fold(part.trim()) === fold(name.trim())),
    )
    return matches.length === 1 ? matches[0]?.[0] : undefined
  }
  const stageCode = match(catalog.data?.stages, stage?.name)
  if (selected?.kind === 'task') {
    const type = match(catalog.data?.tasks, task?.name)
    if (type && type !== defaults.task_type) {
      defaults.task_type = type
      delete defaults.material_type
      delete defaults.work_quantity
      delete defaults.stage_code
    }
    if (task?.planned_workers) defaults.workers = String(task.planned_workers)
  } else {
    if (stageCode) defaults.stage_code = stageCode
    defaults.surface_m2 = String(project.surface)
    defaults.num_floors = String(project.levels)
    defaults.region = demand.data?.region ?? defaults.region ?? ''
    const leaves = project.tasks.filter(
      (t) => t.stage_id === stage?.id && !t.has_children && !t.archive_reason,
    )
    defaults.tasks = String(leaves.length)
    const units: Record<string, string> = {
      'm³': 'quantity_m3',
      m3: 'quantity_m3',
      'm²': 'quantity_m2',
      m2: 'quantity_m2',
      m: 'quantity_m',
      kg: 'quantity_kg',
      points: 'quantity_point',
      point: 'quantity_point',
    }
    const totals: Record<string, number> = {}
    for (const leaf of leaves) {
      const field = units[leaf.unit?.trim() ?? '']
      if (field && leaf.target_quantity) totals[field] = (totals[field] ?? 0) + leaf.target_quantity
    }
    for (const field of Object.values(units)) {
      defaults[field] = String(Number((totals[field] ?? 0).toFixed(3)))
    }
    const start = leaves.flatMap((t) => (t.start_date ? [t.start_date] : [])).sort()[0] ?? project.start_date
    if (start) {
      defaults.start_year = start.slice(0, 4)
      defaults.start_month = String(Number(start.slice(5, 7)))
    }
  }
  const generate = async (body: { kind: 'task' | 'stage'; parameters: Record<string, unknown> }) => {
    const e = await api<ProjectEstimate>(`/projects/${project.id}/estimates`, {
      method: 'POST',
      body: { ...body, target_id: selected?.id },
    })
    setRecord(e)
    setEditing(false)
    void qc.invalidateQueries({ queryKey: estimateKey(project.id) })
    return e.result
  }
  const name = task?.name ?? stage?.name ?? initial?.target_name ?? 'Élément supprimé'
  const writable =
    !!(selected?.kind === 'task' ? task : stage) &&
    access.writable &&
    !task?.archive_reason &&
    !task?.has_children
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Estimation · ${name}`}
      description={
        record && !editing
          ? undefined
          : 'Vérifiez les paramètres du modèle. Le calcul conserve le planning actuel.'
      }
      size="side"
    >
      <div className="flex flex-col gap-5">
        {record && (
          <div hidden={editing}>
            {writable && (
              <Button
                variant="plain"
                size="sm"
                className="mb-3"
                icon={<ArrowLeft size={15} aria-hidden="true" />}
                onClick={() => setEditing(true)}
              >
                Revoir les paramètres
              </Button>
            )}
            <EstimateReview key={record.id} project={project} estimate={record} onClose={onClose} />
          </div>
        )}
        {record && !editing ? null : catalog.isPending || demand.isPending || history.isPending ? (
          <PageSkeleton />
        ) : catalog.isError ? (
          <ErrorState error={catalog.error} />
        ) : writable && selected?.id ? (
          <>
            {remembered && (
              <Button
                variant="secondary"
                className="h-auto! min-h-11 py-2 whitespace-normal!"
                onClick={() => {
                  setRecord(remembered)
                  setEditing(false)
                }}
              >
                {editing ? 'Revenir au résultat' : 'Examiner la dernière prédiction'} ·{' '}
                {formatNumber(remembered.result.duration_days)} j
              </Button>
            )}
            {selected.kind === 'task' ? (
              <TaskTool
                stageCode={stageCode}
                planned={task}
                key={`${selected.id}:${remembered?.id ?? 'new'}`}
                catalog={catalog.data}
                defaults={defaults}
                predict={generate}
              />
            ) : (
              <StageTool
                key={`${selected.id}:${remembered?.id ?? 'new'}`}
                catalog={catalog.data}
                defaults={defaults}
                predict={generate}
              />
            )}
          </>
        ) : null}
      </div>
    </Dialog>
  )
}

function EstimateReview({
  project,
  estimate: e,
  onClose,
}: {
  project: ProjectDetail
  estimate: ProjectEstimate
  onClose: () => void
}) {
  const { can, user } = useAuth()
  const { notify } = useToast()
  const qc = useQueryClient()
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus()
  }, [])
  const result = e.result
  const task = project.tasks.find((t) => t.id === e.task_id)
  const materialResults = 'materials' in result ? (result.materials ?? []) : []
  const [duration, setDuration] = useState(String(Math.round(result.duration_days * 100) / 100))
  const [workers, setWorkers] = useState(String(e.parameters.workers ?? task?.planned_workers ?? ''))
  const [takeDuration, setTakeDuration] = useState(true)
  const [takeWorkers, setTakeWorkers] = useState(true)
  const [materials, setMaterials] = useState(
    materialResults.map((m) => ({ ...m, quantity: Math.round(m.quantity * 1000) / 1000, chosen: true })),
  )
  const [error, setError] = useState<string | null>(null)
  const apply = useProjectAction<Record<string, unknown>>(project.id, (body) => ({
    path: `/projects/${project.id}/estimates/${e.id}/apply`,
    method: 'POST',
    body,
  }))
  const allowed =
    e.kind === 'task' &&
    e.status === 'proposed' &&
    project.can_manage &&
    task &&
    task.progress === 0 &&
    !task.actual_start_date &&
    !task.archive_reason &&
    !task.has_children &&
    project.engineer.id === user?.id &&
    can('predictions.validate') &&
    can('tasks.update')
  return (
    <section aria-label="Vérifier les prévisions" className="flex flex-col gap-4">
      <div className="rounded-card border-separator bg-surface-2 flex flex-col gap-3 border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 ref={heading} tabIndex={-1} className="text-headline font-semibold outline-none">
            Résultat enregistré · {formatNumber(result.duration_days)}{' '}
            {result.duration_days === 1 ? 'jour' : 'jours'}
          </h3>
          <EstimateStatus estimate={e} />
        </div>
        {e.kind === 'task' ? (
          <table className="text-footnote w-full text-right tabular-nums">
            <caption className="sr-only">Comparaison avec le planning actuel</caption>
            <thead>
              <tr className="text-label-2">
                <th className="text-left font-medium" scope="col">
                  Tâche
                </th>
                <th scope="col" className="py-2 font-medium">
                  Planning
                </th>
                <th scope="col" className="text-accent font-semibold">
                  Estimation
                </th>
              </tr>
            </thead>
            <tbody className="divide-separator border-separator divide-y border-t">
              <tr>
                <th scope="row" className="py-2 text-left font-medium">
                  Durée
                </th>
                <td>{formatNumber(task?.duration_days)} j</td>
                <td className="text-accent font-semibold">{formatNumber(result.duration_days)} j</td>
              </tr>
              <tr>
                <th scope="row" className="py-2 text-left font-medium">
                  Effectif
                </th>
                <td>{task?.planned_workers ?? '—'}</td>
                <td className="text-accent font-semibold">{e.parameters.workers ?? '—'}</td>
              </tr>
            </tbody>
          </table>
        ) : (
          <div className="text-body">
            <p className="text-accent font-semibold">Durée estimée de l’étape</p>
            <p className="text-footnote">
              Durée du planning de cette étape · {stageDays(project, e.stage_id)}
            </p>
          </div>
        )}
        {e.kind === 'task' && (
          <div className="text-footnote flex flex-wrap justify-between gap-2">
            {task?.duration_days != null && (
              <span>Écart de durée · {formatNumber(result.duration_days - task.duration_days)} j</span>
            )}
            {'labour_hours' in result && <span>Main-d’œuvre · {formatNumber(result.labour_hours)} h</span>}
          </div>
        )}
        <p className="text-caption text-label-2 wrap-anywhere">
          {formatDateTime(e.created_at)} · {e.model_version}
        </p>
      </div>
      <AiNotices warnings={result.warnings} notice={result.notice} />
      {e.kind === 'stage' && (
        <Alert tone="info">
          Cette durée sert à comparer le planning. Les durées des tâches et leurs dates restent inchangées.
        </Alert>
      )}
      {'materials' in result && !result.materials && (
        <p className="text-footnote text-label-2">
          Pas d’estimation de matériaux pour cette tâche (non couverte par ML06).
        </p>
      )}
      {materialResults.length ? (
        <AiMaterialsTable materials={materialResults} caption="Quantités prédites" />
      ) : null}
      {task &&
        project.materials
          .filter((m) => m.task_id === task.id)
          .map((m) => (
            <p key={m.id} className="text-footnote">
              {m.name} · prévu {formatNumber(m.planned_quantity)} {m.unit} · utilisé{' '}
              {formatNumber(m.used_quantity)} {m.unit}
            </p>
          ))}
      {e.status === 'applied' ? (
        <p className="text-body">
          Valeurs retenues : {e.retained?.duration_days ?? 'durée conservée'} j ·{' '}
          {e.retained?.planned_workers ?? 'effectif conservé'} ouvrier(s). Application le{' '}
          {formatDateTime(e.applied_at)}.
        </p>
      ) : null}
      {allowed ? (
        <>
          <h3 className="text-headline font-semibold">Valeurs à retenir</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="border-separator flex flex-col justify-between gap-3 rounded-xl border p-3">
              <Checkbox
                label="Appliquer la durée"
                checked={takeDuration}
                onChange={(ev) => setTakeDuration(ev.target.checked)}
              />
              <Input
                label="Durée retenue (jours ouvrés)"
                type="number"
                min={0.01}
                max={1000}
                step={0.01}
                disabled={!takeDuration}
                value={duration}
                onChange={(ev) => setDuration(ev.target.value)}
              />
            </div>
            <div className="border-separator flex flex-col justify-between gap-3 rounded-xl border p-3">
              <Checkbox
                label="Appliquer l’effectif"
                checked={takeWorkers}
                onChange={(ev) => setTakeWorkers(ev.target.checked)}
              />
              <Input
                label="Effectif retenu"
                type="number"
                min={1}
                max={500}
                step={1}
                disabled={!takeWorkers}
                value={workers}
                onChange={(ev) => setWorkers(ev.target.value)}
              />
            </div>
          </div>
          {materials.map((m, i) => {
            const current = project.materials.filter(
              (v) =>
                v.task_id === task.id &&
                v.name.trim().toLocaleLowerCase() === m.label.trim().toLocaleLowerCase() &&
                v.unit === m.unit,
            )
            return (
              <div key={m.code} className="bg-surface-2 border-separator rounded-xl border p-3">
                <Checkbox
                  label={`Retenir ${m.label}`}
                  checked={m.chosen}
                  onChange={(ev) =>
                    setMaterials((v) => v.map((x, j) => (j === i ? { ...x, chosen: ev.target.checked } : x)))
                  }
                />
                <p className="text-footnote text-label-2 my-2">
                  Prévu actuellement :{' '}
                  {current.length === 1
                    ? `${formatNumber(current[0]?.planned_quantity)} ${m.unit}`
                    : current.length > 1
                      ? 'plusieurs lignes à regrouper'
                      : 'aucune ligne'}
                  . Consommation réelle et prix conservés.
                </p>
                <Input
                  label={`Quantité retenue · ${m.label} (${m.unit})`}
                  type="number"
                  min={0}
                  step={0.001}
                  value={Number.isNaN(m.quantity) ? '' : m.quantity}
                  disabled={!m.chosen}
                  onChange={(ev) =>
                    setMaterials((v) =>
                      v.map((x, j) => (j === i ? { ...x, quantity: ev.target.valueAsNumber } : x)),
                    )
                  }
                />
              </div>
            )
          })}
          <p className="text-footnote text-label-2">
            Les nouveaux matériaux sont ajoutés sans prix connu, à renseigner dans Matériaux. Après
            application, utilisez « Recalculer » pour proposer les dates ; celles-ci sont conservées
            jusque-là.
          </p>
          {error ? <Alert>{error}</Alert> : null}
          <Button
            className="h-auto! min-h-11 py-2 whitespace-normal!"
            disabled={apply.isPending || (!takeDuration && !takeWorkers && !materials.some((m) => m.chosen))}
            loading={apply.isPending}
            onClick={() => {
              const d = Number(duration),
                w = Number(workers),
                chosen = materials.filter((m) => m.chosen)
              if (
                (takeDuration && (!Number.isFinite(d) || d <= 0 || d > 1000)) ||
                (takeWorkers && (!Number.isInteger(w) || w < 1 || w > 500)) ||
                chosen.some((m) => !Number.isFinite(m.quantity) || m.quantity < 0)
              ) {
                setError('Vérifiez les durées, effectifs et quantités retenus.')
                return
              }
              setError(null)
              apply.mutate(
                {
                  duration_days: takeDuration ? d : null,
                  planned_workers: takeWorkers ? w : null,
                  materials: chosen.map(({ code, quantity }) => ({ code, quantity })),
                },
                {
                  onSuccess: () => {
                    void qc.invalidateQueries({ queryKey: estimateKey(project.id) })
                    notify(
                      'Prévisions appliquées. Les dates sont conservées ; vous pouvez recalculer le planning.',
                    )
                    onClose()
                  },
                  onError: (err) => setError(errorMessage(err)),
                },
              )
            }}
          >
            Valider et appliquer les prévisions
          </Button>
        </>
      ) : e.kind === 'task' && e.status === 'proposed' ? (
        <Alert tone="info">
          Consultation uniquement : l’application est réservée à une tâche non démarrée et à l’ingénieur
          responsable.
        </Alert>
      ) : null}
    </section>
  )
}
function stageDays(project: ProjectDetail, id: string | null) {
  const tasks = project.tasks.filter((t) => t.stage_id === id && !t.has_children)
  if (!tasks.length || tasks.some((t) => !t.start_date || !t.end_date)) return 'dates incomplètes'
  const starts = tasks.map((t) => t.start_date ?? '').sort(),
    ends = tasks.map((t) => t.end_date ?? '').sort()
  const start = starts[0],
    end = ends.at(-1)
  return start && end ? `${formatDate(start)} → ${formatDate(end)}` : 'dates incomplètes'
}
