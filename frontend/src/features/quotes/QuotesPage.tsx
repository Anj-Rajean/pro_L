import { FileText } from 'lucide-react'
import { Link, useNavigate } from 'react-router'

import { DataTable, type Column } from '@/components/ui/DataTable'
import { PageHeader } from '@/components/ui/Settings'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'
import { formatDate } from '@/lib/format'

import { formatAr, QUOTE_STATUS } from '../business/labels'
import { useQuotes } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import type { Quote } from '../business/types'

export function QuotesPage() {
  const { can } = useAuth()
  const navigate = useNavigate()
  const query = useQuotes()
  const isClient = can('quotes.respond')
  const columns: Column<Quote>[] = [
    {
      key: 'reference',
      header: 'Devis',
      cell: (q) => (
        <>
          <Link to={`/devis/${q.id}`} className="text-accent font-semibold whitespace-nowrap hover:underline">
            {q.reference}
          </Link>
          <span className="block whitespace-nowrap tabular-nums sm:hidden">{formatAr(q.total)}</span>
        </>
      ),
    },
    { key: 'request', header: 'Demande', cell: (q) => q.request_title, hideBelow: 'md' },
    {
      key: 'client',
      header: isClient ? 'Ingénieur' : 'Client',
      cell: (q) => (isClient ? q.engineer_name : q.client_name),
      hideBelow: 'lg',
    },
    {
      key: 'total',
      header: 'Montant',
      cell: (q) => <span className="whitespace-nowrap tabular-nums">{formatAr(q.total)}</span>,
      hideBelow: 'sm',
    },
    {
      key: 'status',
      header: 'Statut',
      cell: (q) => <StatusBadge map={QUOTE_STATUS} status={q.is_expired ? 'expire' : q.status} />,
    },
    { key: 'valid', header: 'Valable jusqu’au', cell: (q) => formatDate(q.valid_until), hideBelow: 'md' },
  ]
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={isClient ? 'Mes devis' : 'Devis'}
        description={
          isClient
            ? 'Acceptez, refusez ou demandez une révision de vos devis.'
            : 'Les devis de vos demandes attribuées.'
        }
      />
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <DataTable
          caption="Devis"
          columns={columns}
          rows={query.data}
          rowKey={(q) => q.id}
          loading={query.isPending}
          onRowClick={(q) => void navigate(`/devis/${q.id}`)}
          empty={<EmptyState icon={<FileText className="size-8" aria-hidden="true" />} title="Aucun devis" />}
        />
      )}
    </div>
  )
}
