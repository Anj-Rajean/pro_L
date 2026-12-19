import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { SettingsSection } from '@/components/ui/Settings'
import { Skeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'

import { formatAr, formatPercent } from '../business/labels'
import { useQuote, useSimulations } from '../business/queries'
import { lotsOf } from '../quotes/versions'
import { useProjectContext } from './useProjectContext'

/** Estimation, contrat et matériaux restent séparés : ils ne mesurent pas la même chose. */
export function BudgetPage() {
  const project = useProjectContext()
  const { user, can } = useAuth()
  const quote = useQuote(project.quote_id)
  const simulations = useSimulations(project.client.id === user?.id && can('simulations.run'))
  const simulation = simulations.data?.find((s) => s.demands.some((d) => d.id === project.request_id))
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <h2 className="text-title3 font-semibold">Finances du chantier</h2>
      <MetricGrid label="Budget du projet">
        <MetricCard
          label="Montant du devis accepté"
          value={formatAr(project.budget)}
          detail="Montant contractuel"
          to={`/devis/${project.quote_id}`}
        />
        {quote.data?.amendments?.length ? (
          <MetricCard
            label="Devis initial TTC"
            value={formatAr(quote.data.total)}
            to={'/devis/' + project.quote_id}
          />
        ) : null}
        {project.labor?.length ? (
          <>
            <MetricCard
              label="Main-d’œuvre prévue"
              value={formatAr(project.labor.reduce((sum, row) => sum + row.planned_cost, 0))}
            />
            <MetricCard
              label="Main-d’œuvre constatée"
              value={
                project.labor.some((row) => row.actual_cost !== null)
                  ? formatAr(project.labor.reduce((sum, row) => sum + (row.actual_cost ?? 0), 0))
                  : 'À renseigner'
              }
              detail="Selon les temps saisis uniquement"
            />
          </>
        ) : null}
        {simulation ? (
          <MetricCard
            label="Estimation de départ"
            value={formatAr(simulation.estimate.cost)}
            detail="Indicative, avant étude"
            to={`/simulations/${simulation.id}`}
          />
        ) : null}
        <MetricCard
          label="Matériaux prévus"
          value={project.materials.length ? formatAr(project.materials_planned_cost) : 'Non renseigné'}
          to={`/projets/${project.id}/materiaux`}
        />
        <MetricCard
          label="Matériaux utilisés"
          value={project.materials.length ? formatAr(project.materials_used_cost) : 'Non renseigné'}
          to={`/projets/${project.id}/materiaux`}
        />
      </MetricGrid>
      <p className="text-body text-label-2">
        Le coût des matériaux n’est pas le coût total de la construction : il ne comprend ni la main-d’œuvre
        ni les autres prestations du devis. IOLTY n’enregistre pas les paiements.
      </p>
      <SettingsSection
        padded
        title="Répartition du devis par lot"
        description="Le montant accepté, réparti par nature de travaux."
      >
        {quote.isPending ? (
          <Skeleton className="h-32 w-full" />
        ) : quote.isError ? (
          <ErrorState error={quote.error} onRetry={() => void quote.refetch()} />
        ) : (
          <ul className="flex flex-col gap-4">
            {lotsOf(quote.data.lines).map((lot) => {
              const share = quote.data.total ? (lot.total / quote.data.total) * 100 : 0
              return (
                <li key={lot.name} className="flex flex-col gap-1.5">
                  <div className="text-body flex flex-wrap justify-between gap-x-3">
                    <span className="font-medium">{lot.name}</span>
                    <span className="tabular-nums">
                      {formatAr(lot.total)}{' '}
                      <span className="text-label-2">({formatPercent(Math.round(share))})</span>
                    </span>
                  </div>
                  <div aria-hidden="true" className="bg-fill h-2 overflow-hidden rounded-full">
                    <div className="bg-accent h-full rounded-full" style={{ width: `${share}%` }} />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </SettingsSection>
    </div>
  )
}
