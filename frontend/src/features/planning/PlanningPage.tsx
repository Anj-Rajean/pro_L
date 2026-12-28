import {
  CirclePause,
  ClockAlert,
  ChevronDown,
  Download,
  FileJson,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  SlidersHorizontal,
  WandSparkles,
} from 'lucide-react'
import { useState, type ComponentType } from 'react'
import { Navigate, useParams } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, EmptyState, ErrorState } from '@/components/ui/States'
import { paramTabs } from '@/components/ui/paramTabs'
import { PlanningNavigation, type ViewGroup } from './PlanningNavigation'
import { useEstimateAccess } from './useEstimates'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
import { StageDelayDialog } from './StageDelayDialog'
import { contractGap } from '../business/journey'
import type { Stage, Task } from '../business/types'
import { OptimizationDialog } from './OptimizationDialog'
import { api } from '@/lib/api'
import { cn } from '@/lib/cn'
import { saveBlob } from '@/lib/download'
import { formatDate, today as todayIso } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { useUrlParams } from '@/lib/useUrlParams'

import { formatNumber, formatPercent } from '../business/labels'
import { useCriticalPath, useProject } from '../business/queries'
import { PredictionsSection } from '../projects/PredictionsSection'
import { PlanningDialogs, type PlanningAction } from '../projects/PlanningDialogs'
import { ProjectEstimatesSection } from './ProjectEstimates'
import { CalendarView } from './CalendarView'
import { GanttView } from './GanttView'
import { KanbanView } from './KanbanView'
import {
  buildRows,
  dayOf,
  FILTER_KEYS,
  matches,
  toCsv,
  withAncestors,
  type Row,
  type ViewProps,
} from './model'
import { OverviewView } from './OverviewView'
import { PertView } from './PertView'
import { PlanningToolbar } from './PlanningToolbar'
import { RecalculateDialog } from './RecalculateDialog'
import { TableView } from './TableView'
import { TaskSheet } from './TaskSheet'

interface PlanningView {
  key: string
  label: string
  group: ViewGroup
  view?: ComponentType<ViewProps>
  tree?: boolean
}
const VIEWS: PlanningView[] = [
  { key: 'tableau', group: 'Tâches', label: 'Tableau', view: TableView, tree: true },
  { key: 'kanban', group: 'Tâches', label: 'Kanban', view: KanbanView },
  { key: 'gantt', group: 'Dates', label: 'Gantt', view: GanttView, tree: true },
  { key: 'calendrier', group: 'Dates', label: 'Calendrier', view: CalendarView },
  { key: 'synthese', group: 'Analyse', label: 'Vue d’ensemble', view: OverviewView },
  { key: 'pert', group: 'Analyse', label: 'PERT', view: PertView },
  { key: 'estimations', group: 'Analyse', label: 'Estimations IA' },
]

/** Espace de planification : plusieurs vues des mêmes tâches, avec des filtres communs. */
export function PlanningPage() {
  const { id = '' } = useParams()
  const { notify } = useToast()
  const [params, update] = useUrlParams()
  const query = useProject(id)
  const { can, user } = useAuth()
  const { readable } = useEstimateAccess(query.data)
  const [optimizing, setOptimizing] = useState(false)
  const [delayStage, setDelayStage] = useState<{ stage: Stage; task: Task } | null>(null)
  const path = useCriticalPath(id, (query.data?.tasks.length ?? 0) > 0)
  const [pending, setPending] = useState<PlanningAction | null>(null)
  const sheet = params.get('task')
  const [confirming, setConfirming] = useState(false)
  // Ancienne adresse des matériaux, peut-être gardée en favori.
  if (params.get('vue') === 'materiaux') return <Navigate to={`/projets/${id}/materiaux`} replace />
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />

  const project = query.data
  const manage = project.can_manage
  const optimizer = can('tasks.update') && project.engineer.id === user?.id
  const today = dayOf(todayIso())
  const all = buildRows(project, path.data?.tasks ?? [], params.get('sous') === '0')
  const kept = all.filter((row) => matches(row, params))
  const views = VIEWS.filter((v) => v.key !== 'estimations' || readable)
  const { active, items } = paramTabs(params, 'vue', views)
  const estimates = active === 'estimations'
  const current = VIEWS.find((v) => v.key === active)
  const View = current?.view ?? OverviewView
  // Même périmètre que les compteurs : tâches élémentaires non archivées.
  const counted = (row: Row) => row.unit && !row.task.archive_reason
  const rows = current?.tree ? withAncestors(all, kept) : kept
  const opened = all.find((r) => r.task.id === sheet)
  const leaves = project.tasks.filter((t) => !t.has_children && !t.archive_reason)
  const completedStages = project.stages.filter((stage) => {
    const tasks = leaves.filter((t) => t.stage_id === stage.id)
    return (
      tasks.length > 0 &&
      tasks.every((t) => t.status === 'terminee' && t.progress === 100 && !!t.validated_at)
    )
  })
  const late = leaves.filter((t) => t.is_late).length
  const blocked = leaves.filter((t) => t.status === 'bloquee').length
  // Rien à surveiller : la colonne disparaît, sauf si son filtre est encore actif.
  const showAlerts =
    late > 0 || blocked > 0 || params.get('retard') === '1' || params.get('statut') === 'bloquee'
  const completed = leaves.filter((t) => t.status === 'terminee').length
  const showProposals = project.status !== 'annule' && (manage || project.predictions.length > 0)
  const awaitingReview = manage && project.predictions.some((p) => p.status === 'proposee')
  const missing = path.data?.missing ?? []
  const firstStage = project.stages[0]

  const exportObservations = async () => {
    try {
      const data = await api<unknown[]>('/projects/' + project.id + '/observations')
      saveBlob(
        new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
        'releves-' + project.reference + '.json',
      )
    } catch (e) {
      notify(errorMessage(e), 'error')
    }
  }
  const exports: DropdownItem[] = []
  if (kept.length)
    exports.push({
      icon: <FileSpreadsheet className="size-4" aria-hidden="true" />,
      label: kept.length === all.length ? 'Planning (CSV)' : 'Planning filtré (CSV)',
      onSelect: () =>
        saveBlob(
          new Blob([toCsv(project, kept)], { type: 'text/csv;charset=utf-8' }),
          `planning-${project.reference}.csv`,
        ),
    })
  if (manage)
    exports.push({
      icon: <FileJson className="size-4" aria-hidden="true" />,
      label: 'Relevés vérifiés (JSON)',
      onSelect: () => void exportObservations(),
    })

  const change = (key: string, value: string) =>
    update((next) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
  const setSheet = (id: string | null) => change('task', id ?? '')
  const reset = () => update((next) => FILTER_KEYS.forEach((key) => next.delete(key)))

  const tools: DropdownItem[] = []
  if (optimizer && (all.length || !manage))
    tools.push({
      label: manage ? 'Optimiser le planning' : 'Historique des scénarios',
      icon: <WandSparkles className="size-4" aria-hidden="true" />,
      onSelect: () => setOptimizing(true),
    })
  if (manage && all.length)
    tools.push({
      label: 'Recalculer les dates',
      icon: <RefreshCw className="size-4" aria-hidden="true" />,
      onSelect: () => setConfirming(true),
    })

  /** Active ou retire le filtre d'un compteur, dans une vue qui affiche les tâches filtrées. */
  function toggleFilter(key: 'retard' | 'statut', value: string) {
    update((next) => {
      if (params.get(key) === value) next.delete(key)
      else {
        next.set(key, value)
        next.delete('sous')
        if (estimates || active === 'pert') next.delete('vue')
      }
    })
  }

  function alertFilter(key: 'retard' | 'statut', value: string, count: number, label: string) {
    const selected = params.get(key) === value
    return (
      <button
        key={key}
        type="button"
        aria-pressed={selected}
        disabled={!selected && count === 0}
        className={cn(
          'text-footnote enabled:hover:bg-fill flex min-h-8 items-center justify-between gap-2 rounded-lg px-2 text-left max-md:min-h-11',
          selected && 'bg-fill font-semibold',
          !count && !selected && 'text-label-2',
          count > 0 && (key === 'retard' ? 'text-danger' : 'text-warning'),
        )}
        onClick={() => toggleFilter(key, value)}
      >
        <span className="flex items-center gap-1.5">
          {key === 'retard' ? (
            <ClockAlert aria-hidden="true" className="size-4" />
          ) : (
            <CirclePause aria-hidden="true" className="size-4" />
          )}
          {label}
        </span>{' '}
        <strong
          className={cn(
            'rounded-md px-1.5 tabular-nums',
            count > 0 && (key === 'retard' ? 'bg-danger-soft' : 'bg-warning-soft'),
          )}
        >
          {count}
        </strong>
      </button>
    )
  }

  return (
    <div className="flex min-w-0 flex-col gap-4 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-headline sm:text-title2 font-semibold tracking-tight">Planning des travaux</h2>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {tools.length > 0 && (
            <Dropdown
              floating
              label="Outils du planning"
              trigger={
                <>
                  <SlidersHorizontal className="size-4" aria-hidden="true" />
                  <span className="max-sm:hidden">Outils</span>{' '}
                  <ChevronDown className="size-3.5 max-sm:hidden" aria-hidden="true" />
                </>
              }
              triggerClassName={buttonClass('secondary', 'sm', 'max-sm:px-2!')}
              items={tools}
            />
          )}
          {manage && (
            <Button
              size="sm"
              variant="emphasis"
              aria-label="Nouvelle étape"
              icon={<Plus className="size-4" aria-hidden="true" />}
              onClick={() => setPending({ kind: 'stage', stage: null })}
            >
              <span className="max-sm:hidden">Nouvelle étape</span>
              <span className="sm:hidden">Étape</span>
            </Button>
          )}
        </div>
      </div>
      {all.length > 0 && (
        <div className="border-separator grid grid-cols-2 items-start gap-y-4 border-b pb-5 lg:auto-cols-fr lg:grid-flow-col lg:grid-cols-none">
          <div className="pr-3 sm:pr-4">
            <p className="text-footnote text-label-2">Avancement</p>
            <p className="text-title3 font-semibold tabular-nums">
              {project.progress_available === false ? 'À planifier' : formatPercent(project.progress)}
            </p>
            {project.progress_available !== false && (
              <div className="bg-fill mt-1.5 h-1.5 overflow-hidden rounded-full">
                <div className="bg-accent h-full rounded-full" style={{ width: `${project.progress}%` }} />
              </div>
            )}
          </div>
          <div className="border-separator border-l px-3 sm:px-4">
            <p className="text-footnote text-label-2">Tâches terminées</p>
            <button
              type="button"
              aria-pressed={params.get('statut') === 'terminee'}
              className="text-headline hover:text-accent font-semibold tabular-nums max-md:min-h-11"
              onClick={() => toggleFilter('statut', 'terminee')}
            >
              {completed} / {leaves.length}
              <span className="sr-only"> tâches terminées, filtrer</span>
            </button>
            <p className="text-label-2 text-caption">
              Étapes vérifiées · {completedStages.length}/{project.stages.length}
            </p>
          </div>
          <div className="border-separator pr-3 sm:pr-4 lg:border-l lg:pl-4">
            <p className="text-footnote text-label-2">
              {project.actual_end_date ? 'Fin réelle' : 'Fin prévisionnelle'}
            </p>
            <p className="text-headline font-semibold tabular-nums">
              {formatDate(project.actual_end_date ?? project.planned_end_date)}
            </p>
            {project.contract_end_date && (
              <p
                className={cn(
                  'text-caption',
                  (project.contract_gap_days ?? 0) > 0 ? 'text-danger font-semibold' : 'text-label-2',
                )}
              >
                Échéance contractuelle · {formatDate(project.contract_end_date)}
                {contractGap(project) && ` · ${contractGap(project)}`}
              </p>
            )}
            <p className="text-label-2 text-caption">
              Durée minimale ·{' '}
              <span>
                {typeof path.data?.total_days === 'number'
                  ? `${formatNumber(path.data.total_days)} j ouvrés`
                  : '—'}
              </span>
            </p>
          </div>
          {showAlerts && (
            <div
              role="group"
              aria-label="Filtrer les tâches à surveiller"
              className="border-separator grid border-l px-1 sm:px-2"
            >
              {(late > 0 || params.get('retard') === '1') &&
                alertFilter('retard', '1', late, 'Échéances dépassées')}
              {(blocked > 0 || params.get('statut') === 'bloquee') &&
                alertFilter('statut', 'bloquee', blocked, 'Bloquées')}
            </div>
          )}
        </div>
      )}
      {all.length > 0 && project.progress_available === false && (
        <Alert tone="info">Donnez une durée à une tâche pour voir l’avancement.</Alert>
      )}
      <PlanningNavigation
        items={items.map((item, i) => ({ ...item, group: views[i]?.group ?? 'Analyse' }))}
      />
      {estimates ? (
        <ProjectEstimatesSection project={project} />
      ) : all.length === 0 && (active !== 'tableau' || !firstStage) ? (
        <EmptyState
          title="Aucune tâche"
          description={
            manage
              ? 'Créez une étape, puis ajoutez ses tâches avec « + ».'
              : 'Le planning n’est pas encore fait.'
          }
        />
      ) : (
        <>
          {all.length > 0 && (
            <PlanningToolbar
              stages={project.stages}
              params={params}
              shown={kept.filter(counted).length}
              total={all.filter(counted).length}
              onChange={change}
              onReset={reset}
              exportMenu={
                exports.length > 0 && (
                  <Dropdown
                    floating
                    label="Exporter"
                    trigger={
                      <>
                        <Download className="size-4" aria-hidden="true" />
                        <span className="max-sm:hidden">Exporter</span>
                      </>
                    }
                    triggerClassName={buttonClass('plain')}
                    items={exports}
                  />
                )
              }
            />
          )}
          {path.isError ? <Alert tone="warning">{errorMessage(path.error)}</Alert> : null}
          {missing.length ? (
            <Alert tone="info" title="Chemin critique indisponible">
              {`Durée à renseigner pour ${missing.length} tâche(s) : ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? '…' : '.'}`}
            </Alert>
          ) : null}
          {all.length && !kept.length ? (
            <EmptyState
              title="Aucune tâche ne correspond aux filtres"
              action={
                <Button variant="secondary" onClick={reset}>
                  Réinitialiser les filtres
                </Button>
              }
            />
          ) : (
            <View
              project={project}
              rows={rows}
              today={today}
              selectedId={sheet}
              onOpen={(task) => setSheet(task.id)}
              onAction={setPending}
              criticalTasks={path.data?.tasks}
              onDelay={optimizer && manage ? (stage, task) => setDelayStage({ stage, task }) : undefined}
            />
          )}
        </>
      )}
      {showProposals && (estimates || !readable || !all.length || awaitingReview) ? (
        <PredictionsSection project={project} />
      ) : null}
      {opened ? (
        <TaskSheet
          project={project}
          row={opened}
          onClose={() => setSheet(null)}
          onAction={(action) => {
            setSheet(null)
            setPending(action)
          }}
        />
      ) : null}
      {optimizer && manage && delayStage && (
        <StageDelayDialog
          key={delayStage.task.id}
          project={project}
          stage={delayStage.stage}
          task={delayStage.task}
          onClose={() => setDelayStage(null)}
          onOptimize={() => {
            setDelayStage(null)
            setOptimizing(true)
          }}
        />
      )}
      {optimizer && optimizing && (
        <OptimizationDialog key={id} project={project} onClose={() => setOptimizing(false)} />
      )}
      <PlanningDialogs project={project} pending={pending} onClose={() => setPending(null)} />
      <RecalculateDialog projectId={id} open={confirming} onClose={() => setConfirming(false)} />
    </div>
  )
}
