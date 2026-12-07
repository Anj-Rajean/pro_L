import { ClipboardList } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { buttonClass } from '@/components/ui/Button'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { Select } from '@/components/ui/Select'
import { PageHeader } from '@/components/ui/Settings'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'
import { formatDate } from '@/lib/format'

import { DEMAND_STATUS, formatNumber } from '../business/labels'
import { useDemands } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import type { DemandSummary } from '../business/types'

const FILTERS = [
  { value: 'ouvertes', label: 'En cours' },
  ...Object.entries(DEMAND_STATUS).map(([value, def]) => ({ value, label: def.label })),
]

export function DemandsPage() {
  const { user, can } = useAuth()
  const navigate = useNavigate()
  const [status, setStatus] = useState('')
  const query = useDemands(status)
  const isClient = can('demands.create')
  const columns: Column<DemandSummary>[] = [
    {
      key: 'reference',
      header: 'Demande',
      cell: (d) => (
        <Link to={`/demandes/${d.id}`} className="text-accent font-semibold hover:underline">
          {d.reference} · {d.title}
        </Link>
      ),
    },
    { key: 'city', header: 'Ville', cell: (d) => d.city, hideBelow: 'md' },
    { key: 'surface', header: 'Surface', cell: (d) => `${formatNumber(d.surface)} m²`, hideBelow: 'lg' },
    ...(user?.role_kind === 'CLIENT'
      ? []
      : [
          {
            key: 'client',
            header: 'Client',
            cell: (d: DemandSummary) => `${d.client.first_name} ${d.client.last_name}`,
            hideBelow: 'md' as const,
          },
        ]),
    {
      key: 'engineer',
      header: 'Ingénieur',
      className: 'xl:whitespace-nowrap',
      cell: (d) => (d.engineer ? `${d.engineer.first_name} ${d.engineer.last_name}` : '—'),
      hideBelow: 'lg',
    },
    { key: 'status', header: 'Statut', cell: (d) => <StatusBadge map={DEMAND_STATUS} status={d.status} /> },
    {
      key: 'created_at',
      header: 'Déposée le',
      className: 'whitespace-nowrap',
      cell: (d) => formatDate(d.created_at),
      hideBelow: 'md',
    },
  ]
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={isClient ? 'Mes demandes' : 'Demandes de construction'}
        description={
          isClient
            ? 'Suivez vos demandes, de l’étude technique jusqu’au devis.'
            : user?.role_kind === 'ENGINEER'
              ? 'Les demandes dont vous êtes l’ingénieur responsable.'
              : 'Toutes les demandes : affectez un ingénieur aux nouvelles demandes.'
        }
        actions={
          isClient ? (
            <Link to="/demandes/nouvelle" className={buttonClass('primary')}>
              Nouvelle demande
            </Link>
          ) : null
        }
      />
      <div className="max-w-xs">
        <Select
          label="Statut"
          options={FILTERS}
          placeholder="Tous"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
        />
      </div>
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <DataTable
          caption="Demandes de construction"
          columns={columns}
          rows={query.data}
          rowKey={(d) => d.id}
          loading={query.isPending}
          onRowClick={(d) => void navigate(`/demandes/${d.id}`)}
          empty={
            <EmptyState
              icon={<ClipboardList className="size-8" aria-hidden="true" />}
              title="Aucune demande"
              description={
                isClient ? 'Déposez une demande pour qu’un ingénieur étudie votre projet.' : undefined
              }
            />
          }
        />
      )}
    </div>
  )
}
