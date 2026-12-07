import { ArrowLeft, Download, Plus, RefreshCw } from 'lucide-react'
import { useState, type ComponentType } from 'react'
import { Link, useParams } from 'react-router'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, EmptyState, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/cn'
import { formatDate, today as todayIso } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { formatNumber, formatPercent, PROJECT_STATUS } from '../business/labels'
import { useCriticalPath, useProject } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import { MaterialsSection } from '../projects/MaterialsSection'
import { PlanningDialogs, type PlanningAction } from '../projects/PlanningDialogs'
import { useProjectAction } from '../projects/useProjectAction'
import { CalendarView } from './CalendarView'
import { GanttView } from './GanttView'
import { KanbanView } from './KanbanView'
import { buildRows, dayOf, FILTER_KEYS, matches, toCsv, withAncestors, type ViewProps } from './model'
import { OverviewView } from './OverviewView'
import { PertView } from './PertView'
import { PlanningToolbar } from './PlanningToolbar'
import { TableView } from './TableView'
import { TaskSheet } from './TaskSheet'
import { useUrlParams } from './useUrlParams'

const VIEWS: { key: string; label: string; view?: ComponentType<ViewProps>; tree?: boolean }[] = [
  { key: '', label: 'Vue d’ensemble', view: OverviewView },
  { key: 'tableau', label: 'Tableau', view: TableView, tree: true },
  { key: 'gantt', label: 'Gantt', view: GanttView, tree: true },
  { key: 'calendrier', label: 'Calendrier', view: CalendarView },
  { key: 'kanban', label: 'Kanban', view: KanbanView },
  { key: 'pert', label: 'PERT', view: PertView },
  { key: 'materiaux', label: 'Matériaux' },
]

/** Sur petit écran, amène l'onglet actif dans la partie visible de la barre. */
function showTab(link: HTMLAnchorElement | null) {
  const bar = link?.closest('nav')
  if (link && bar) bar.scrollLeft = link.offsetLeft - (bar.clientWidth - link.offsetWidth) / 2
}

function download(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

function Figure({ label, value, danger }: { label: string; value: string; danger?: boolean }) {
  return (
    <div>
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
  const [sheet, setSheet] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)
  const recalculate = useProjectAction<undefined>(id, () => ({
    path: `/projects/${id}/planning/recalculate`,
    method: 'POST',
  }))
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />

  const project = query.data
  const manage = project.can_manage
  const today = dayOf(todayIso())
  const all = buildRows(project, path.data?.tasks ?? [], params.get('sous') === '0')
  const kept = all.filter((row) => matches(row, params))
  const current = VIEWS.find((v) => v.key === (params.get('vue') ?? '')) ?? VIEWS[0]
  const View = current?.view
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
  const reset = () => update((next) => FILTER_KEYS.forEach((key) => next.delete(key)))
  const linkTo = (key: string) => {
    const next = new URLSearchParams(params)
    if (key) next.set('vue', key)
    else next.delete('vue')
    return `?${next.toString()}`
  }

  return (
    <div className="flex flex-col gap-6">
      <Link
        to={`/projets/${project.id}`}
        className="text-accent text-body flex items-center gap-1 hover:underline max-md:min-h-11"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {project.name}
      </Link>
      <PageHeader
        eyebrow={project.reference}
        title="Planification"
        description={<StatusBadge map={PROJECT_STATUS} status={project.status} />}
        actions={
          <>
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
            {kept.length ? (
              <Button
                variant="secondary"
                icon={<Download className="size-4" aria-hidden="true" />}
                onClick={() => download(`planning-${project.reference}.csv`, toCsv(project, kept))}
              >
                Exporter (CSV)
              </Button>
            ) : null}
          </>
        }
      />
      <Card>
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <Figure label="Avancement" value={formatPercent(project.progress)} />
          <Figure label="Début" value={formatDate(project.actual_start_date ?? project.start_date)} />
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
      <nav
        aria-label="Vues du planning"
        className="relative -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0 print:hidden"
      >
        <ul className="border-separator flex w-max min-w-full gap-1 border-b">
          {VIEWS.map((v) => (
            <li key={v.key}>
              <Link
                to={linkTo(v.key)}
                preventScrollReset
                aria-current={v === current ? 'page' : undefined}
                ref={v === current ? showTab : undefined}
                className={cn(
                  'text-body -mb-px flex min-h-11 items-center border-b-2 px-3 font-medium whitespace-nowrap',
                  v === current
                    ? 'border-accent text-accent font-semibold'
                    : 'text-label-2 hover:text-label border-transparent',
                )}
              >
                {v.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {!View ? (
        <MaterialsSection project={project} />
      ) : all.length === 0 && (current.key !== 'tableau' || !firstStage) ? (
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
