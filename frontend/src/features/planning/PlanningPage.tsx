import { CalendarDays, Download, GanttChart, ListTree, Plus, RefreshCw } from 'lucide-react'
import { useState, type ComponentType } from 'react'
import { Navigate, useParams } from 'react-router'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Card } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, EmptyState, ErrorState } from '@/components/ui/States'
import { paramTabs } from '@/components/ui/paramTabs'
import { TabNav } from '@/components/ui/TabNav'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { cn } from '@/lib/cn'
import { saveBlob } from '@/lib/download'
import { formatDate, today as todayIso } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { useUrlParams } from '@/lib/useUrlParams'

import { formatAr, formatNumber, formatPercent } from '../business/labels'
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

const VIEWS: { key: string; label: string; view: ComponentType<ViewProps>; tree?: boolean }[] = [
  { key: 'tableau', label: 'Tableau', view: TableView, tree: true },
  { key: 'synthese', label: 'Vue d’ensemble', view: OverviewView },
  { key: 'gantt', label: 'Gantt', view: GanttView, tree: true },
  { key: 'calendrier', label: 'Calendrier', view: CalendarView },
  { key: 'kanban', label: 'Kanban', view: KanbanView },
  { key: 'pert', label: 'PERT', view: PertView },
]

function Figure({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className="rounded-card border-separator bg-surface px-4 py-3 shadow-card">
      <dt className="text-footnote text-label-2">{label}</dt>
      <dd className={cn('text-headline font-semibold tabular-nums', danger && 'text-danger')}>{value}</dd>
    </div>
  )
}

/** Espace de planification : plusieurs vues des mêmes tâches, avec des filtres communs. */
export function PlanningPage() {
  const { id = '' } = useParams()
  const { notify } = useToast()
  const [params, update] = useUrlParams()
  const query = useProject(id)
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
  const today = dayOf(todayIso())
  const all = buildRows(project, path.data?.tasks ?? [], params.get('sous') === '0')
  const kept = all.filter((row) => matches(row, params))
  const { active, items } = paramTabs(params, 'vue', VIEWS)
  const current = VIEWS.find((v) => v.key === active)
  const View = current?.view ?? OverviewView
  const rows = current?.tree ? withAncestors(all, kept) : kept
  const opened = all.find((r) => r.task.id === sheet)
  const late = all.filter((r) => !r.task.has_children && r.task.is_late).length
  const missing = path.data?.missing ?? []
  const firstStage = project.stages[0]

  const change = (key: string, value: string) =>
    update((next) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
  const setSheet = (id: string | null) => change('task', id ?? '')
  const reset = () => update((next) => FILTER_KEYS.forEach((key) => next.delete(key)))

  return (
    <div className="flex flex-col gap-6">
      <div className="border-separator bg-surface rounded-card flex flex-wrap items-center justify-between gap-4 border px-5 py-4 shadow-card">
        <div>
          <p className="text-footnote text-label-2 uppercase tracking-wide">Projet {project.reference}</p>
          <h2 className="text-title3 font-semibold">{project.name}</h2>
          <p className="text-body text-label-2">Planning des travaux · {project.city}</p>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          {manage ? (
            <>
              {firstStage ? (
                <Button
                  icon={<Plus className="size-4" aria-hidden="true" />}
                  onClick={() =>
                    setPending({ kind: 'task', state: { mode: 'create', stage: firstStage, parent: null } })
                  }
                >
                  Nouvelle tâche
                </Button>
              ) : null}
              <Button
                variant={firstStage ? 'secondary' : 'primary'}
                icon={<Plus className="size-4" aria-hidden="true" />}
                onClick={() => setPending({ kind: 'stage', stage: null })}
              >
                Nouvelle étape
              </Button>
              {all.length ? (
                <Button
                  variant="secondary"
                  icon={<RefreshCw className="size-4" aria-hidden="true" />}
                  onClick={() => setConfirming(true)}
                >
                  Recalculer
                </Button>
              ) : null}
            </>
          ) : null}
          {manage ? (
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  const data = await api<unknown[]>('/projects/' + project.id + '/observations')
                  saveBlob(
                    new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }),
                    'releves-' + project.reference + '.json',
                  )
                } catch (e) {
                  notify(errorMessage(e), 'error')
                }
              }}
            >
              Exporter les relevés vérifiés
            </Button>
          ) : null}
          {kept.length ? (
            <Button
              variant="secondary"
              icon={<Download className="size-4" aria-hidden="true" />}
              onClick={() =>
                saveBlob(
                  new Blob([toCsv(project, kept)], { type: 'text/csv;charset=utf-8' }),
                  `planning-${project.reference}.csv`,
                )
              }
            >
              Exporter (CSV)
            </Button>
          ) : null}
        </div>
      </div>
      {project.status !== 'annule' && (manage || project.predictions.length > 0) ? (
        <PredictionsSection project={project} />
      ) : null}
      <ProjectEstimatesSection
        project={project}
        onOpen={(target) => setPending({ kind: 'estimate', target })}
      />
      <Card className="border-0 bg-transparent p-0 shadow-none">
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <Figure label="Budget contractuel" value={formatAr(project.budget)} />
          <Figure
            label="Avancement des travaux"
            value={project.progress_available === false ? 'À planifier' : formatPercent(project.progress)}
          />
          <Figure
            label="Travaux à terminer ou contrôler"
            value={String(project.work_blockers?.length ?? 0)}
          />
          <Figure label="Fin prévue" value={formatDate(project.planned_end_date)} />
          <Figure
            label="Durée minimale"
            value={
              typeof path.data?.total_days === 'number'
                ? `${formatNumber(path.data.total_days)} j ouvrés`
                : '—'
            }
          />
          <Figure label="Tâches en retard" value={String(late)} danger={late > 0} />
        </dl>
      </Card>
      {project.progress_available === false ? (
        <Alert tone="info">
          À planifier · indiquez une durée positive sur une tâche de travaux sans enfant. Le démarrage fixe
          les durées de référence.
        </Alert>
      ) : null}
      <div className="border-separator bg-surface rounded-card flex items-center gap-2 overflow-x-auto border px-3 shadow-card">
        <ListTree className="text-accent size-4 shrink-0" aria-hidden="true" />
        <TabNav label="Vues du planning" items={items} />
        <div className="ml-auto hidden shrink-0 items-center gap-1 text-footnote text-label-2 lg:flex">
          <GanttChart className="size-4" aria-hidden="true" /> Gantt
          <CalendarDays className="ml-2 size-4" aria-hidden="true" /> Calendrier
        </div>
      </div>
      {all.length === 0 && (active !== 'tableau' || !firstStage) ? (
        <EmptyState
          title="Aucune tâche"
          description={
            manage
              ? 'Ajoutez une étape puis des tâches, ou faites proposer un planning depuis la page du projet.'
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
