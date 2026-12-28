import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'
import { formatDate } from '@/lib/format'

import { engineerTodosOf } from '../business/journey'
import { formatPercent } from '../business/labels'
import { useDemands, useProjects, useQuotes } from '../business/queries'
import { SpaceRow, SpaceSection, TodoList } from './SpaceParts'

/** Accueil de l'ingénieur : ce qui attend son action, puis ses chantiers en cours. */
export function EngineerDashboard() {
  const { can } = useAuth()
  const access = {
    demands: can('demands.read_assigned'),
    quotes: can('quotes.manage_assigned'),
    projects: can('projects.read_assigned'),
  }
  const demands = useDemands('', access.demands)
  const quotes = useQuotes(access.quotes)
  const projects = useProjects(access.projects)
  const queries = [
    ...(access.demands ? [demands] : []),
    ...(access.quotes ? [quotes] : []),
    ...(access.projects ? [projects] : []),
  ]
  const failed = queries.find((q) => q.isError)
  if (failed)
    return (
      <ErrorState
        error={failed.error}
        onRetry={() => queries.forEach((q) => (q.isError ? void q.refetch() : undefined))}
      />
    )
  if (queries.some((q) => q.isPending)) return <PageSkeleton />
  const todos = engineerTodosOf({ demands: demands.data ?? [], quotes: quotes.data ?? [] })
  const sites = (projects.data ?? [])
    .filter((p) => ['planifie', 'en_cours', 'suspendu'].includes(p.status))
    .sort((a, b) => b.late_tasks - a.late_tasks || b.last_activity_at.localeCompare(a.last_activity_at))
  return (
    <>
      {todos.length ? (
        <TodoList todos={todos} />
      ) : (
        <p className="text-body text-label-2">Rien à faire pour l’instant.</p>
      )}
      {sites.length ? (
        <SpaceSection title="Chantiers">
          <ul>
            {sites.map((p) => (
              <SpaceRow
                key={p.id}
                to={`/projets/${p.id}`}
                title={p.name}
                detail={
                  p.late_tasks
                    ? `${p.late_tasks} tâche${p.late_tasks > 1 ? 's' : ''} en retard`
                    : p.status === 'suspendu'
                      ? 'À l’arrêt'
                      : [
                          p.current_stage,
                          p.planned_end_date && `fin prévue le ${formatDate(p.planned_end_date)}`,
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'Planning à faire'
                }
                value={formatPercent(p.progress)}
              />
            ))}
          </ul>
        </SpaceSection>
      ) : null}
    </>
  )
}
