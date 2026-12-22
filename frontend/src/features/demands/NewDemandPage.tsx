import { useNavigate, useSearchParams } from 'react-router'

import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'

import { keys, useApiMutation, useSimulations } from '../business/queries'
import { CHARACTERISTICS_DEFAULTS } from '../business/schemas'
import type { DemandDetail } from '../business/types'
import type { DemandFormInput } from './demandSchema'
import { DemandForm } from './DemandForm'

const EMPTY: DemandFormInput = {
  ...CHARACTERISTICS_DEFAULTS,
  title: '',
  description: '',
  address: '',
  city: '',
  land_area: Number.NaN,
  budget: Number.NaN,
  desired_start: '',
}

export function NewDemandPage() {
  const [params] = useSearchParams()
  const simulationId = params.get('simulation')
  const simulations = useSimulations()
  const navigate = useNavigate()
  const { notify } = useToast()
  const create = useApiMutation<DemandDetail, Record<string, unknown>>(
    (body) => ({ path: '/demands', method: 'POST', body }),
    { invalidate: [keys.demandLists], setData: (d) => keys.demand(d.id) },
  )
  if (simulationId && simulations.isPending) return <PageSkeleton />
  const sim = simulations.data?.find((s) => s.id === simulationId)
  const defaults: DemandFormInput = sim
    ? {
        ...EMPTY,
        house_model: sim.house_model ?? undefined,
        surface: sim.surface,
        levels: sim.levels,
        rooms: sim.rooms,
        construction_type: sim.construction_type as DemandFormInput['construction_type'],
        roof_type: sim.roof_type as DemandFormInput['roof_type'],
        finish_level: sim.finish_level as DemandFormInput['finish_level'],
        region: (sim.region ?? '') as DemandFormInput['region'],
        budget: sim.estimate.cost,
        title: sim.label ?? '',
      }
    : EMPTY
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Nouvelle demande de construction"
        description={
          sim
            ? 'Les caractéristiques de votre simulation sont reprises : complétez les informations du terrain.'
            : 'Un ingénieur étudiera votre projet et vous proposera un devis.'
        }
      />
      <Card>
        <DemandForm
          initialEngineer={params.get('engineer') ?? undefined}
          progressive
          defaults={defaults}
          submitLabel="Soumettre la demande"
          onSubmit={async (payload) => {
            const created = await create.mutateAsync({ ...payload, simulation_id: sim?.id ?? null })
            notify(`Demande ${created.reference} soumise.`)
            void navigate(`/demandes/${created.id}`, { replace: true })
          }}
        />
      </Card>
    </div>
  )
}
