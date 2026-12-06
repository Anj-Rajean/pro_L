import { HardHat } from 'lucide-react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'
import { formatDate } from '@/lib/format'

import { formatAr, formatPercent, PROJECT_STATUS } from '../business/labels'
import { useProjects } from '../business/queries'
import { ProgressBar, StatusBadge } from '../business/StatusBadge'

export function ProjectsPage() {
  const { user } = useAuth()
  const query = useProjects()
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={user?.role_kind === 'CLIENT' ? 'Mon projet' : 'Projets'}
        description="Planning, avancement et matériaux des chantiers."
      />
      {query.isPending ? (
        <PageSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<HardHat className="size-8" aria-hidden="true" />}
          title="Aucun projet"
          description="Un projet est créé lorsque le client accepte un devis."
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {query.data.map((p) => (
            <li key={p.id}>
              <Link
                to={`/projets/${p.id}`}
                className="rounded-card border-separator bg-surface shadow-card hover:border-accent/50 flex h-full flex-col gap-3 border p-5 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-footnote text-label-2">{p.reference}</p>
                    <h2 className="text-headline font-semibold">{p.name}</h2>
                  </div>
                  <StatusBadge map={PROJECT_STATUS} status={p.status} />
                </div>
                <ProgressBar value={p.progress} label={`Avancement de ${p.name}`} />
                <p className="text-body flex justify-between">
                  <span>Avancement {formatPercent(p.progress)}</span>
                  <span className="tabular-nums">{formatAr(p.budget)}</span>
                </p>
                <p className="text-footnote text-label-2">
                  {user?.role_kind === 'CLIENT'
                    ? `Ingénieur : ${p.engineer.first_name} ${p.engineer.last_name}`
                    : `Client : ${p.client.first_name} ${p.client.last_name}`}
                  {p.start_date ? ` · début ${formatDate(p.start_date)}` : ''}
                  {p.planned_end_date ? ` · fin prévue ${formatDate(p.planned_end_date)}` : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
