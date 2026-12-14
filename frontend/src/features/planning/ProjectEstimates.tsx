import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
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
import { errorMessage } from '@/lib/forms'
import { formatDateTime } from '@/lib/format'
import { formatNumber } from '../business/labels'
import { useDemand } from '../business/queries'
import type { ProjectDetail } from '../business/types'
import { useAiCatalog } from '../ai/queries'
import { AiMaterialsTable, AiNotices } from '../ai/AiResultParts'
import type { AiTaskResult, AiStageResult } from '../ai/types'
import { useProjectAction } from '../projects/useProjectAction'
import { TaskTool, StageTool } from './EstimateForms'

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
const estimateKey = (id: string) => ['project-estimates', id]
const useEstimates = (id: string) =>
  useQuery({ queryKey: estimateKey(id), queryFn: () => api<ProjectEstimate[]>(`/projects/${id}/estimates`) })
const permitted = (project: ProjectDetail, userId: string | undefined, all: boolean) =>
  project.engineer.id === userId || all

/** Les résultats préparatoires restent dans le dossier de l’ingénieur ; le client voit les valeurs validées. */
export function ProjectEstimatesSection({
  project,
  onOpen,
}: {
  project: ProjectDetail
  onOpen: (target: EstimateTarget) => void
}) {
  const { user, can } = useAuth()
  if (!permitted(project, user?.id, can('projects.read_all'))) return null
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
  const [review, setReview] = useState<ProjectEstimate | null>(null)
  const [target, setTarget] = useState('')
  const options = [
    ...project.tasks
      .filter((t) => !t.has_children)
      .map((t) => ({ value: `task:${t.id}`, label: `Tâche · ${t.name}` })),
    ...project.stages.map((s) => ({ value: `stage:${s.id}`, label: `Étape · ${s.name}` })),
  ]
  return (
    <SettingsSection
      padded
      title="Estimations des tâches et étapes"
      description="Préparez les durées, les effectifs et les quantités de matériaux avec les modèles, puis choisissez les valeurs à retenir."
    >
      <div className="flex flex-col gap-4">
        {project.can_manage ? (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Select
              label="Tâche ou étape à estimer"
              placeholder="Choisir dans ce projet"
              options={options}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
            />
            <Button
              variant="secondary"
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
        {q.data?.length ? (
          <details>
            <summary className="text-accent text-body cursor-pointer font-semibold">
              Historique des estimations ({q.data.length})
            </summary>
            <ul className="mt-3 flex flex-col gap-2">
              {q.data.map((e) => (
                <li
                  key={e.id}
                  className="border-separator flex flex-wrap items-center justify-between gap-3 border-b py-3"
                >
                  <div>
                    <p className="font-semibold">{e.target_name}</p>
                    <p className="text-footnote text-label-2">
                      {formatDateTime(e.created_at)} · {e.status === 'applied' ? 'Appliquée' : 'À examiner'} ·{' '}
                      {e.model_version}
                    </p>
                  </div>
                  <Button size="sm" variant="secondary" onClick={() => setReview(e)}>
                    Consulter l’estimation
                  </Button>
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
      {review ? (
        <ProjectEstimateDialog project={project} initial={review} onClose={() => setReview(null)} />
      ) : null}
    </SettingsSection>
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
  const { user, can } = useAuth()
  const [record, setRecord] = useState<ProjectEstimate | null>(initial ?? null)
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
  const remembered = initial ?? latest
  const defaults: Record<string, string> = {}
  if (selected?.kind === 'task') {
    if (task?.planned_workers) defaults.workers = String(task.planned_workers)
  } else {
    defaults.surface_m2 = String(project.surface)
    defaults.num_floors = String(project.levels)
    defaults.region = demand.data?.region ?? ''
    defaults.tasks = String(project.tasks.filter((t) => t.stage_id === stage?.id && !t.has_children).length)
    if (project.start_date) {
      defaults.start_year = project.start_date.slice(0, 4)
      defaults.start_month = String(Number(project.start_date.slice(5, 7)))
    }
  }
  for (const [key, value] of Object.entries(remembered?.parameters ?? {}))
    if (value !== null) defaults[key] = String(value)
  const generate = async (body: { kind: 'task' | 'stage'; parameters: Record<string, unknown> }) => {
    const e = await api<ProjectEstimate>(`/projects/${project.id}/estimates`, {
      method: 'POST',
      body: { ...body, target_id: selected?.id },
    })
    setRecord(e)
    void qc.invalidateQueries({ queryKey: estimateKey(project.id) })
    return e.result
  }
  const name = task?.name ?? stage?.name ?? initial?.target_name ?? 'Élément supprimé'
  const writable = project.can_manage && project.engineer.id === user?.id && can('tasks.create')
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Estimation · ${name}`}
      description="Vérifiez les paramètres du modèle. Rien ne change dans le planning avant votre validation."
      size="lg"
    >
      <div className="flex flex-col gap-5">
        {catalog.isPending || demand.isPending || history.isPending ? (
          <PageSkeleton />
        ) : catalog.isError ? (
          <ErrorState error={catalog.error} />
        ) : writable && selected?.id ? (
          <>
            {selected.kind === 'task' ? (
              <TaskTool
                key={`${selected.id}:${remembered?.id ?? 'new'}`}
                catalog={catalog.data}
                defaults={defaults}
                predict={generate}
                onEdit={() => setRecord(null)}
              />
            ) : (
              <StageTool
                key={`${selected.id}:${remembered?.id ?? 'new'}`}
                catalog={catalog.data}
                defaults={defaults}
                predict={generate}
                onEdit={() => setRecord(null)}
              />
            )}
          </>
        ) : null}
        {record ? (
          <EstimateReview key={record.id} project={project} estimate={record} onClose={onClose} />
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
    !task.has_children &&
    project.engineer.id === user?.id &&
    can('predictions.validate') &&
    can('tasks.update')
  return (
    <section
      aria-label="Vérifier les prévisions"
      className="border-separator flex flex-col gap-4 border-t pt-5"
    >
      <p className="text-headline font-semibold">
        Résultat enregistré · {formatNumber(result.duration_days)} jours
      </p>
      <p className="text-footnote text-label-2">
        {e.model_version} · {formatDateTime(e.created_at)} ·{' '}
        {e.status === 'applied' ? 'Appliquée' : 'À examiner'}
      </p>
      <AiNotices warnings={result.warnings} notice={result.notice} />
      {e.kind === 'stage' ? (
        <Alert tone="info">
          Cette durée sert à comparer le planning. Les durées des tâches et leurs dates restent inchangées.
        </Alert>
      ) : null}
      {e.kind === 'stage' ? (
        <p className="text-body">Durée du planning de cette étape : {stageDays(project, e.stage_id)}.</p>
      ) : null}
      {e.kind === 'task' ? (
        <p className="text-body">
          Prévisions actuelles : {task?.duration_days ?? '—'} j · {task?.planned_workers ?? '—'} ouvrier(s).{' '}
          {'labour_hours' in result ? `Main-d’œuvre prédite : ${formatNumber(result.labour_hours)} h.` : ''}
        </p>
      ) : null}
      {materialResults.length ? (
        <AiMaterialsTable materials={materialResults} caption="Quantités prédites" />
      ) : null}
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
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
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
            <div>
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
              <div key={m.code} className="bg-fill rounded-xl p-3">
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
  return start && end ? `${start} → ${end}` : 'dates incomplètes'
}
