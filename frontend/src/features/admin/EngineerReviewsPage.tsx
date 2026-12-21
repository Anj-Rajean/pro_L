import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { PageHeader } from '@/components/ui/Settings'
import { ErrorState } from '@/components/ui/States'
import { api } from '@/lib/api'
import { formatDate } from '@/lib/format'

interface Review {
  id: string
  first_name: string
  last_name: string
  email: string
  qualification: string | null
  specialization: string | null
  verification_status: string
  submitted_at: string | null
}

export function EngineerReviewsPage() {
  const reviews = useQuery({
    queryKey: ['admin', 'engineer-reviews'],
    queryFn: () => api<Review[]>('/admin/matching/engineers/reviews'),
  })
  if (reviews.isError) return <ErrorState error={reviews.error} onRetry={() => void reviews.refetch()} />
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Vérifications professionnelles"
        description="Dossiers d’ingénieurs à examiner et décisions précédentes."
      />
      <div className="flex flex-col gap-3">
        {reviews.data?.map((row) => (
          <Link
            key={row.id}
            to={`/admin/utilisateurs/${row.id}`}
            className="rounded-card border-separator border p-4 hover:underline"
          >
            <strong>
              {row.first_name} {row.last_name}
            </strong>{' '}
            · {row.verification_status}
            <p>
              {row.qualification ?? 'Qualification non renseignée'} ·{' '}
              {row.specialization ?? 'Spécialité non renseignée'}
            </p>
            <p>
              {row.email} · Dossier reçu le {row.submitted_at ? formatDate(row.submitted_at) : '—'}
            </p>
          </Link>
        ))}
        {reviews.data?.length === 0 ? <p>Aucun dossier ingénieur.</p> : null}
      </div>
    </div>
  )
}
