import { useState, type ComponentType } from 'react'
import { Navigate, useParams } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, EmptyState, ErrorState } from '@/components/ui/States'
import { paramTabs } from '@/components/ui/paramTabs'
import { TabNav } from '@/components/ui/TabNav'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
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
import { useProjectAction } from '../projects/useProjectAction'
import { ProjectEstimatesSection } from './ProjectEstimates'
import { CalendarView } from './CalendarView'
import { GanttView } from './GanttView'
import { KanbanView } from './KanbanView'
import { buildRows, dayOf, FILTER_KEYS, matches, toCsv, withAncestors, type ViewProps } from './model'
import { OverviewView } from './OverviewView'
import { PertView } from './PertView'
import { PlanningToolbar } from './PlanningToolbar'
import { TableView } from './TableView'
import { TaskSheet } from './TaskSheet'

const VIEWS: {
  key: string
  label: string
  view?: ComponentType<ViewProps>
  tree?: boolean
}[] = [
  { key: 'tableau', label: 'Tableau', view: TableView, tree: true },
  { key: 'synthese', label: 'Vue d’ensemble', view: OverviewView },
  { key: 'gantt', label: 'Gantt', view: GanttView, tree: true },
  { key: 'calendrier', label: 'Calendrier', view: CalendarView },
  { key: 'kanban', label: 'Kanban', view: KanbanView },
  { key: 'pert', label: 'PERT', view: PertView },
]

function Figure({
  label,
  value,
  danger,
  progress,
}: {
  label: string
  value: string
  danger?: boolean
  progress?: number
}) {
  return (
    <div className="min-w-0 px-3 sm:px-4">
      <dt className={cn('text-footnote', danger ? 'text-danger' : 'text-label-2')}>{label}</dt>
      <dd
        className={cn(
          'text-headline sm:text-title3 mt-1 font-semibold tracking-tight tabular-nums',
          danger && 'text-danger',
        )}
      >
        {value}
        {progress != null && (
          <div className="bg-fill mt-2 h-1 overflow-hidden rounded-full" aria-hidden="true">
            <div className="bg-accent h-full rounded-full" style={{ width: `${progress}%` }} />
          </div>
        )}
      </dd>
    </div>
  )
}

/** Espace de planification : plusieurs vues des mêmes tâches, avec des filtres communs. */
export function PlanningPage() {
  const { id = '' } = useParams()
  const { notify } = useToast()
  const [params, update] = useUrlParams()
  const query = useProject(id)
  const { can, user } = useAuth()
  const [optimizing, setOptimizing] = useState<'plan' | 'delay' | null>(null)
  const path = useCriticalPath(id, (query.data?.tasks.length ?? 0) > 0)
  const [pending, setPending] = useState<PlanningAction | null>(null)
  const sheet = params.get('task')
  const [confirming, setConfirming] = useState(false)
  const recalculate = useProjectAction<undefined>(id, () => ({
    path: `/projects/${id}/planning/recalculate`,
    method: 'POST',
  }))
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
  const { active, items } = paramTabs(params, 'vue', VIEWS)
  const current = VIEWS.find((v) => v.key === active)
  const View = current?.view ?? OverviewView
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
  const late = all.filter((r) => !r.task.has_children && r.task.is_late).length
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
      label: kept.length === all.length ? 'Planning (CSV)' : 'Planning filtré (CSV)',
      onSelect: () =>
        saveBlob(
          new Blob([toCsv(project, kept)], { type: 'text/csv;charset=utf-8' }),
          `planning-${project.reference}.csv`,
        ),
    })
  if (manage)
    exports.push({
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

  return (
    <div className="flex min-w-0 flex-col gap-4 sm:gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-title3 sm:text-title2 font-semibold tracking-tight">Planning des travaux</h2>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {manage ? (
            <>
              <Button
                size="sm"
                className="rounded-full! max-sm:grow"
                onClick={() => setPending({ kind: 'stage', stage: null })}
              >
                Nouvelle étape
              </Button>
              {all.length ? (
                <Button
                  size="sm"
                  className="rounded-full! max-sm:grow"
                  variant="secondary"
                  onClick={() => setConfirming(true)}
                >
                  Recalculer
                </Button>
              ) : null}
            </>
          ) : null}
          {optimizer && manage && all.length > 0 && (
            <Button
              size="sm"
              className="rounded-full! max-sm:grow"
              variant="secondary"
              onClick={() => setOptimizing('delay')}
            >
              Signaler un retard
            </Button>
          )}
          {optimizer && (all.length > 0 || !manage) && (
            <Button
              size="sm"
              className="rounded-full! max-sm:grow"
              variant="secondary"
              onClick={() => setOptimizing('plan')}
            >
              {manage ? 'Optimiser le planning' : 'Historique des scénarios'}
            </Button>
          )}
          {exports.length > 0 && (
            <Dropdown
              label="Exporter"
              trigger="Exporter"
              triggerClassName={buttonClass('secondary', 'sm', 'rounded-full!')}
              items={exports}
            />
          )}
        </div>
      </div>
      <dl className="bg-surface rounded-card border-separator shadow-card grid grid-cols-2 gap-y-5 border py-5 sm:grid-cols-3 xl:grid-cols-6">
        <Figure
          label="Avancement"
          progress={project.progress_available === false ? undefined : project.progress}
          value={project.progress_available === false ? 'À planifier' : formatPercent(project.progress)}
        />
        <Figure
          label="Tâches terminées"
          value={`${leaves.filter((t) => t.status === 'terminee').length} / ${leaves.length}`}
        />
        <Figure label="Étapes vérifiées" value={`${completedStages.length} / ${project.stages.length}`} />
        <Figure label="Fin prévue" value={formatDate(project.planned_end_date)} />
        <Figure
          label="Durée minimale"
          value={
            typeof path.data?.total_days === 'number' ? `${formatNumber(path.data.total_days)} j ouvrés` : '—'
          }
        />
        <Figure label="Tâches en retard" value={String(late)} danger={late > 0} />
      </dl>
      {project.progress_available === false ? (
        <Alert tone="info">
          À planifier · indiquez une durée positive sur une tâche de travaux sans enfant. Le démarrage fixe
          les durées de référence.
        </Alert>
      ) : null}
      <TabNav variant="segmented" label="Vues du planning" items={items} />
      {all.length === 0 && (active !== 'tableau' || !firstStage) ? (
        <EmptyState
          title="Aucune tâche"
          description={
            manage
              ? 'Dans le tableau, utilisez le bouton « + » d’une étape pour ajouter une tâche. Créez d’abord une étape si nécessaire.'
              : 'Le planning n’est pas encore établi.'
          }
        />
      ) : (
        <>
          <PlanningToolbar
            stages={project.stages}
            params={params}
            shown={kept.length}
            total={all.length}
            onChange={change}
            onReset={reset}
          />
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
              onOpen={(task) => setSheet(task.id)}
              onAction={setPending}
            />
          )}
        </>
      )}
      {active === 'tableau' && <ProjectEstimatesSection project={project} />}
      {project.status !== 'annule' && (manage || project.predictions.length > 0) ? (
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
      {optimizer && optimizing && (
        <OptimizationDialog
          delay={optimizing === 'delay'}
          key={id}
          project={project}
          onClose={() => setOptimizing(null)}
        />
      )}
      <PlanningDialogs project={project} pending={pending} onClose={() => setPending(null)} />
      <ConfirmDialog
        open={confirming}
        title="Recalculer le planning ?"
        description="Les tâches non commencées sont replacées au plus tôt, selon leurs durées et leurs dépendances. Les dates saisies à la main pour ces tâches sont remplacées. Les tâches commencées ne bougent pas."
        confirmLabel="Recalculer"
        onClose={() => setConfirming(false)}
        onConfirm={async () => {
          try {
            const updated = await recalculate.mutateAsync(undefined)
            notify(`Planning recalculé : fin prévue le ${formatDate(updated.planned_end_date)}.`)
          } catch (error) {
            notify(errorMessage(error), 'error')
          }
          setConfirming(false)
        }}
      />
    </div>
  )
}
