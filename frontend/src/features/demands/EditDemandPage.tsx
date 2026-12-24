import { Navigate, useNavigate, useParams } from 'react-router'

import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'

import { keys, useApiMutation, useDemand, useSimulation } from '../business/queries'
import type { DemandDetail } from '../business/types'
import type { DemandFormInput } from './demandSchema'
import { DemandForm } from './DemandForm'

export function EditDemandPage() {
  const { id = '' } = useParams()
  const query = useDemand(id)
  const simulation = useSimulation(query.data?.simulation_id ?? '')
  const navigate = useNavigate()
  const { notify } = useToast()
  const update = useApiMutation<DemandDetail, Record<string, unknown>>(
    (body) => ({ path: `/demands/${id}`, method: 'PUT', body }),
    { setData: (d) => keys.demand(d.id), invalidate: [keys.demandLists] },
  )
  if (query.isPending || simulation.isLoading) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const d = query.data
  if (!d.can_edit) return <Navigate to={`/demandes/${d.id}`} replace />
  const defaults: DemandFormInput = {
    title: d.title,
    description: d.description,
    address: d.address,
    city: d.city,
    land_area: d.land_area ?? Number.NaN,
    budget: d.budget ?? Number.NaN,
    desired_start: d.desired_start ?? '',
    house_model: d.house_model ?? undefined,
    surface: d.surface,
    levels: d.levels,
    rooms: d.rooms,
    construction_type: d.construction_type as DemandFormInput['construction_type'],
    roof_type: d.roof_type as DemandFormInput['roof_type'],
    finish_level: d.finish_level as DemandFormInput['finish_level'],
    region: (d.region ?? '') as DemandFormInput['region'],
  }
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Modifier ${d.reference}`}
        description="Modifiable tant qu’aucun ingénieur n’est affecté."
      />
      <Card>
        <DemandForm
          linkedSimulation={simulation.data}
          defaults={defaults}
          submitLabel="Enregistrer"
          onSubmit={async (payload) => {
            await update.mutateAsync(payload)
            notify('Demande modifiée.')
            void navigate(`/demandes/${id}`)
          }}
        />
      </Card>
    </div>
  )
}
