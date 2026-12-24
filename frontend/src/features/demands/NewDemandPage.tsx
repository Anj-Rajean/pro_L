import { ArrowLeft } from 'lucide-react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { Alert } from '@/components/ui/States'
import { Button } from '@/components/ui/Button'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'

import { keys, useApiMutation, useSimulations } from '../business/queries'
import { demandDefaults } from './demandDefaults'
import type { DemandDetail } from '../business/types'

import { DemandForm } from './DemandForm'

export function NewDemandPage() {
  const [params] = useSearchParams()
  const simulationId = params.get('simulation')
  const simulations = useSimulations()
  const navigate = useNavigate()
  const { notify } = useToast()
  const create = useApiMutation<DemandDetail, Record<string, unknown>>(
    (body) => ({ path: '/demands', method: 'POST', body }),
    {
      invalidate: [keys.demandLists, keys.simulations, ['matching', 'directory']],
      setData: (d) => keys.demand(d.id),
    },
  )
  if (simulations.isPending) return <PageSkeleton />
  const sim = simulations.data?.find((s) => s.id === simulationId)
  const defaults = demandDefaults(sim)
  return (
    <div className="flex flex-col gap-5 pb-8">
      <Link
        to="/demandes"
        className="text-accent text-body flex items-center gap-1 hover:underline max-md:min-h-11"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Demandes
      </Link>
      {simulations.isError ? (
        <Alert>
          Impossible de charger les simulations. Vous pouvez saisir votre projet manuellement.{' '}
          <Button variant="plain" onClick={() => void simulations.refetch()}>
            Réessayer
          </Button>
        </Alert>
      ) : simulationId && !sim ? (
        <Alert tone="warning">
          Simulation introuvable. Sélectionnez une autre simulation ou saisissez votre projet.
        </Alert>
      ) : null}
      <DemandForm
        key={simulationId}
        initialSimulationId={sim?.id}
        simulations={simulations.data ?? []}
        initialEngineer={params.get('engineer') ?? undefined}
        progressive
        defaults={defaults}
        submitLabel="Soumettre la demande"
        onSubmit={async (payload) => {
          const created = await create.mutateAsync(payload)
          notify(`Demande ${created.reference} soumise.`)
          void navigate(`/demandes/${created.id}`, { replace: true })
        }}
      />
    </div>
  )
}
