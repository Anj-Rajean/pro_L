import { useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Dialog } from '@/components/ui/Dialog'
import { Input } from '@/components/ui/Input'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { Alert, ErrorState } from '@/components/ui/States'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'
import { formatDate, formatDateTime } from '@/lib/format'
import { formatNumber } from '../business/labels'
import { useDemand } from '../business/queries'
import type { ProjectDetail } from '../business/types'
import { useAiCatalog } from '../ai/queries'
import { AiMaterialsTable, AiNotices, AiTaskCostTable } from '../ai/AiResultParts'
import type { AiTaskResult, AiStageResult } from '../ai/types'
import { useProjectAction } from '../projects/useProjectAction'
import { useEstimateEligibility, type EstimateTarget } from './estimateEligibility'
import { buildStageParameters, buildTaskParameters } from './estimateInputs'
import { StageForecast } from './StageForecast'
import { taskActions } from './taskActions'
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
/** Les résultats préparatoires restent dans le dossier de l’ingénieur ; le client voit les valeurs validées. */
export function ProjectEstimatesSection({ project }: { project: ProjectDetail }) {
  const { readable } = useEstimateAccess(project)
  const q = useEstimates(project.id, readable)
  const [review, setReview] = useState<ProjectEstimate | null>(null)
  if (!readable) return null
  return (
    <>
      <StageForecast projectId={project.id} />
      <details className="bg-surface rounded-card border-separator shadow-card border px-5">
        <summary className="text-body hover:text-accent cursor-pointer py-4 font-semibold tracking-tight transition-colors">
          Historique des estimations{q.data ? ` (${q.data.length})` : ''}
        </summary>
        <div className="border-separator border-t py-3">
          {q.isError ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
          {q.isPending && <PageSkeleton />}
          {q.data?.length === 0 && (
            <p className="text-footnote text-label-2">Aucune estimation pour l’instant.</p>
          )}
          {q.data?.length ? (
            <ul className="divide-separator divide-y">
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
          ) : null}
        </div>
      </details>
      {review ? (
        <ProjectEstimateDialog project={project} initial={review} onClose={() => setReview(null)} />
      ) : null}
    </>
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

export type Draft = {
  kind: 'task' | 'stage'
  id?: string
  name: string
  stageId?: string
  startDate?: string
  workers?: number | null
  target_quantity?: number | null
  unit?: string | null
  daily_output?: number | null
}
export type Calculation = { kind: Draft['kind']; parameters: Record<string, unknown> }

export function ProjectEstimateDialog({
  project,
  initial,
  target,
  onClose,
}: {
  project: ProjectDetail
  initial?: ProjectEstimate
  target?: EstimateTarget
  onClose: () => void
}) {
  const targetName =
    initial?.target_name ??
    (target
      ? target.kind === 'task'
        ? project.tasks.find((task) => task.id === target.id)?.name
        : project.stages.find((stage) => stage.id === target.id)?.name
      : undefined)
  return (
    <Dialog open onClose={onClose} title={`Estimation · ${targetName ?? 'Élément supprimé'}`} size="side">
      <EstimateContent project={project} initial={initial} target={target} onClose={onClose} />
    </Dialog>
  )
}

export function EstimateContent({
  project,
  initial,
  target,
  onClose,
  draft,
  onPreview,
  onBusy,
}: {
  project: ProjectDetail
  initial?: ProjectEstimate | undefined
  target?: EstimateTarget | undefined
  onClose: () => void
  draft?: Draft
  onBusy?: (busy: boolean) => void
  onPreview?: (body: Calculation | null) => void
}) {
  const catalog = useAiCatalog()
  const demand = useDemand(project.request_id)
  const history = useEstimates(project.id)
  const qc = useQueryClient()
  const eligibility = useEstimateEligibility(project)
  const [record, setRecord] = useState<ProjectEstimate | null>(initial ?? null)
  const [result, setResult] = useState<AiTaskResult | AiStageResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const selected: EstimateTarget | undefined =
    (draft ? { kind: draft.kind, id: draft.id ?? '' } : undefined) ??
    (target
      ? { kind: target.kind, id: target.id }
      : initial
        ? {
            kind: initial.kind,
            id: initial.kind === 'task' ? (initial.task_id ?? '') : (initial.stage_id ?? ''),
          }
        : undefined)
  const task = project.tasks.find((t) => t.id === selected?.id)
  const stage = project.stages.find((s) => s.id === (draft?.stageId ?? task?.stage_id ?? selected?.id))
  const selectedKind = selected?.kind
  const selectedId = selected?.id
  const latest = history.data?.find(
    (e) => e.kind === selectedKind && (selectedKind === 'task' ? e.task_id : e.stage_id) === selectedId,
  )
  const remembered = (record ?? latest)?.parameters
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const direct = !!target && !draft && !initial
  const directEligibility = !direct
    ? null
    : selected?.kind === 'task'
      ? task
        ? eligibility.task(task)
        : { enabled: false, reason: 'Tâche introuvable.' }
      : stage
        ? eligibility.stage(stage, demand.data?.region)
        : { enabled: false, reason: 'Étape introuvable.' }
  const blocked =
    directEligibility && !directEligibility.enabled
      ? (directEligibility.reason ?? 'Estimation indisponible.')
      : null
  const taskInput =
    selected?.kind === 'task'
      ? draft
        ? {
            id: draft.id,
            name: draft.name,
            stage_id: draft.stageId ?? task?.stage_id ?? null,
            target_quantity:
              draft.target_quantity !== undefined ? draft.target_quantity : (task?.target_quantity ?? null),
            unit: draft.unit !== undefined ? draft.unit : (task?.unit ?? null),
            planned_workers: draft.workers !== undefined ? draft.workers : (task?.planned_workers ?? null),
            ...(draft.daily_output !== undefined && { daily_output: draft.daily_output }),
          }
        : task
          ? {
              id: task.id,
              name: task.name,
              stage_id: task.stage_id,
              target_quantity: task.target_quantity,
              unit: task.unit,
              planned_workers: task.planned_workers,
            }
          : null
      : null
  const stageId = draft ? (draft.id ?? null) : (stage?.id ?? selected?.id ?? null)
  const stageName = draft ? draft.name : (stage?.name ?? '')
  const data = catalog.data
  const auto = data
    ? selected?.kind === 'task'
      ? taskInput
        ? buildTaskParameters({
            catalog: data,
            project,
            task: taskInput,
            remembered,
          })
        : { reason: 'Estimation indisponible.' }
      : selected?.kind === 'stage'
        ? buildStageParameters({
            catalog: data,
            project,
            stageId,
            stageName,
            startDate: draft?.startDate,
            region: demand.data?.region,
            remembered,
          })
        : { reason: 'Estimation indisponible.' }
    : { reason: 'L’estimation ne répond pas. Réessayez plus tard.' }
  // Prix de la région du projet ; à l’enregistrement, le serveur la reprend du dossier.
  const taskRegion =
    demand.data?.region && data?.regions.includes(demand.data.region) ? demand.data.region : null
  const loading = catalog.isPending || demand.isPending || history.isPending
  const calculationKey =
    selected && auto.parameters && !blocked
      ? JSON.stringify({ kind: selected.kind, id: selected.id, parameters: auto.parameters })
      : null
  useEffect(() => {
    if (record || loading || blocked || !calculationKey) return
    const parsed = JSON.parse(calculationKey) as {
      kind: Draft['kind']
      id: string
      parameters: Record<string, unknown>
    }
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const isAborted = () => controller.signal.aborted
    const execute = async () => {
      await Promise.resolve()
      if (isAborted()) return
      setError(null)
      setResult(null)
      if (onPreview) {
        onPreview(null)
        onBusy?.(true)
      }
      try {
        const body: Calculation = { kind: parsed.kind, parameters: parsed.parameters }
        if (onPreview) {
          const value = await api<AiTaskResult | AiStageResult>(`/ai/${body.kind}`, {
            method: 'POST',
            body: { ...body.parameters, ...(taskRegion && body.kind === 'task' && { region: taskRegion }) },
            signal: controller.signal,
          })
          controller.signal.throwIfAborted()
          if (isAborted()) return
          setResult(value)
          onPreview(body)
        } else {
          const estimate = await api<ProjectEstimate>(`/projects/${project.id}/estimates`, {
            method: 'POST',
            body: { ...body, target_id: parsed.id },
            signal: controller.signal,
          })
          controller.signal.throwIfAborted()
          if (isAborted()) return
          setRecord(estimate)
          void qc.invalidateQueries({ queryKey: estimateKey(project.id) })
        }
      } catch (err) {
        if (isAborted()) return
        if (onPreview) onPreview(null)
        setError(errorMessage(err))
      } finally {
        if (!isAborted() && onPreview) onBusy?.(false)
      }
    }
    void execute()
    return () => {
      controller.abort()
    }
  }, [attempt, blocked, calculationKey, loading, onBusy, onPreview, project.id, qc, record, taskRegion])
  const pendingResult = !!calculationKey && !result && !error
  return (
    <div className="flex flex-col gap-5">
      {record ? (
        <EstimateReview key={record.id} project={project} estimate={record} onClose={onClose} />
      ) : catalog.isError ? (
        <ErrorState error={catalog.error} />
      ) : loading || pendingResult ? (
        <PageSkeleton />
      ) : blocked ? (
        <Alert tone="info">{blocked}</Alert>
      ) : error ? (
        <>
          <Alert>{error}</Alert>
          <Button
            variant="secondary"

            onClick={() => {
              setError(null)
              setResult(null)
              setAttempt((n) => n + 1)
            }}
          >
            Relancer l’estimation
          </Button>
        </>
      ) : result && selected ? (
        <div className="flex flex-col gap-4">
          {selected.kind === 'task' ? (
            <MetricGrid label="Résultat pour la tâche">
              <MetricCard
                label="Main-d’œuvre"
                value={`${formatNumber((result as AiTaskResult).labour_hours)} h`}
              />
              <MetricCard
                label="Durée avec cette équipe"
                value={`${formatNumber(result.duration_days)} jours`}
              />
            </MetricGrid>
          ) : (
            <dl aria-label="Résultat pour l’étape" aria-live="polite" className="text-body grid gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <dt>Durée estimée de l’étape</dt>
                <dd className="text-accent text-headline font-semibold tabular-nums">
                  {formatNumber(result.duration_days)} {result.duration_days === 1 ? 'jour' : 'jours'}
                </dd>
              </div>
              <div className="text-label-2 text-footnote flex flex-wrap justify-between gap-2">
                <dt>Planning actuel</dt>
                <dd>{stageDays(project, selected.id)}</dd>
              </div>
            </dl>
          )}
          {'materials' in result ? (
            result.materials ? (
              <AiMaterialsTable materials={result.materials} caption="Matériaux consommés" />
            ) : (
              <p className="text-body text-label-2">
                Les matériaux de cette tâche ne peuvent pas être estimés.
              </p>
            )
          ) : null}
          {'cost' in result && result.cost ? <AiTaskCostTable cost={result.cost} /> : null}
          <AiNotices warnings={result.warnings} notice={result.notice} />
        </div>
      ) : auto.reason && !direct ? (
        <Alert tone="info">{auto.reason}</Alert>
      ) : null}
    </div>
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
    taskActions(project, task).estimate &&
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
        <Alert tone="info">Pour comparer seulement. Vos durées et vos dates ne changent pas.</Alert>
      )}
      {'materials' in result && !result.materials && (
        <p className="text-footnote text-label-2">
          Les matériaux de cette tâche ne peuvent pas être estimés.
        </p>
      )}
      {materialResults.length ? (
        <AiMaterialsTable materials={materialResults} caption="Quantités prédites" />
      ) : null}
      {'cost' in result && result.cost ? <AiTaskCostTable cost={result.cost} /> : null}
      {task &&
        project.materials
          .filter((m) => m.task_id === task.id)
          .map((m) => (
            <p key={m.id} className="text-footnote">
              {m.name} · prévu {formatNumber(m.planned_quantity)} {m.unit}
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
                  . Prix conservés.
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
                setError('Vérifiez la durée, les ouvriers et les quantités.')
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
                    notify('C’est appliqué. Les dates n’ont pas changé : recalculez le planning si besoin.')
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
          Lecture seule. Seul l’ingénieur responsable peut appliquer, avant le début de la tâche.
        </Alert>
      ) : null}
    </section>
  )
}
function stageDays(project: ProjectDetail, id: string | null) {
  const stage = project.stages.find((s) => s.id === id)
  if (stage?.duration_days != null && stage.start_date && stage.end_date)
    return `${formatNumber(stage.duration_days)} j ouvrés · ${formatDate(stage.start_date)} → ${formatDate(stage.end_date)}`
  const tasks = project.tasks.filter((t) => t.stage_id === id && !t.has_children && !t.archive_reason)
  if (!tasks.length || tasks.some((t) => !t.start_date || !t.end_date)) return 'dates incomplètes'
  const starts = tasks.map((t) => t.start_date ?? '').sort(),
    ends = tasks.map((t) => t.end_date ?? '').sort()
  const start = starts[0],
    end = ends.at(-1)
  return start && end ? `${formatDate(start)} → ${formatDate(end)}` : 'dates incomplètes'
}
