import { Calculator, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { constructionLabel, finishLabel, formatAr, formatNumber, roofLabel } from '../business/labels'
import { keys, useApiMutation, useSimulations } from '../business/queries'
import type { Simulation } from '../business/types'

export function MySimulationsPage() {
  const query = useSimulations()
  const { notify } = useToast()
  const [toDelete, setToDelete] = useState<Simulation | null>(null)
  const remove = useApiMutation<undefined, string>(
    (id) => ({ path: `/simulations/${id}`, method: 'DELETE' }),
    {
      invalidate: [keys.simulations],
    },
  )

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Mes simulations"
        description="Vos estimations enregistrées. Une simulation peut servir de base à une demande de construction."
        actions={
          <Link to="/simulation" className={buttonClass('primary')}>
            Nouvelle simulation
          </Link>
        }
      />
      {query.isPending ? (
        <PageSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data.length === 0 ? (
        <EmptyState
          icon={<Calculator className="size-8" aria-hidden="true" />}
          title="Aucune simulation"
          description="Estimez le coût de votre maison en quelques secondes."
          action={
            <Link to="/simulation" className={buttonClass('primary')}>
              Simuler
            </Link>
          }
        />
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {query.data.map((sim) => (
            <li key={sim.id}>
              <Card className="flex h-full flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-headline font-semibold">{sim.label ?? 'Simulation sans nom'}</h2>
                    <p className="text-footnote text-label-2">{formatDateTime(sim.created_at)}</p>
                  </div>
                  <Button
                    variant="destructive-plain"
                    size="sm"
                    icon={<Trash2 className="size-4" aria-hidden="true" />}
                    aria-label={`Supprimer la simulation ${sim.label ?? 'sans nom'}`}
                    onClick={() => setToDelete(sim)}
                  />
                </div>
                <p className="text-body text-label-2">
                  {formatNumber(sim.surface)} m² · {sim.levels} niveau(x) · {sim.rooms} pièces ·{' '}
                  {constructionLabel(sim.construction_type)} · toiture{' '}
                  {roofLabel(sim.roof_type).toLowerCase()} · finition{' '}
                  {finishLabel(sim.finish_level).toLowerCase()}
                </p>
                <dl className="grid grid-cols-2 gap-2">
                  <div>
                    <dt className="text-footnote text-label-2">Coût estimé</dt>
                    <dd className="text-headline font-semibold tabular-nums">
                      {formatAr(sim.estimate.cost)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-footnote text-label-2">Durée estimée</dt>
                    <dd className="text-headline font-semibold">
                      {formatNumber(sim.estimate.duration_months)} mois
                    </dd>
                  </div>
                </dl>
                <div className="mt-auto">
                  <Link
                    to={`/demandes/nouvelle?simulation=${sim.id}`}
                    className={buttonClass('secondary', 'sm')}
                  >
                    Demander une étude
                  </Link>
                </div>
              </Card>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        open={toDelete !== null}
        title="Supprimer cette simulation ?"
        description="Les demandes déjà déposées à partir de cette simulation ne sont pas affectées."
        confirmLabel="Supprimer"
        destructive
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          if (!toDelete) return
          try {
            await remove.mutateAsync(toDelete.id)
            notify('Simulation supprimée.')
            setToDelete(null)
          } catch (error) {
            notify(errorMessage(error), 'error')
          }
        }}
      />
    </div>
  )
}
