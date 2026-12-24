import { CircleCheck } from 'lucide-react'
import { Link } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert } from '@/components/ui/States'
import { keys, useApiMutation, useSimulations } from '../business/queries'
import type { DemandDetail } from '../business/types'

import { demandDefaults } from './demandDefaults'
import { DemandForm } from './DemandForm'
import type { PublicEngineer } from './matchingTypes'

export function ProjectDialog({ engineer, onClose }: { engineer: PublicEngineer; onClose: () => void }) {
  const simulations = useSimulations()
  const create = useApiMutation<DemandDetail, Record<string, unknown>>(
    (body) => ({ path: '/demands', method: 'POST', body }),
    {
      invalidate: [keys.demandLists, keys.simulations, ['matching', 'directory']],
      setData: (d) => keys.demand(d.id),
    },
  )
  return (
    <Dialog
      open
      title={create.data ? 'Demande envoyée' : 'Présenter mon projet'}
      size="xl"
      onClose={onClose}
      dismissible={!create.isPending}
      description={engineer.name + ' doit confirmer la prise en charge avant la visite.'}
    >
      {create.data ? (
        <div role="status" className="grid justify-items-start gap-4 pb-4">
          <CircleCheck className="text-accent size-10" aria-hidden />
          <p>
            Votre demande {create.data.reference} a été transmise à {engineer.name}.
          </p>
          <Link className={buttonClass()} to={'/demandes/' + create.data.id}>
            Consulter la demande
          </Link>
        </div>
      ) : simulations.isPending ? (
        <PageSkeleton />
      ) : (
        <>
          {simulations.isError && (
            <Alert>
              Impossible de charger les simulations. Vous pouvez saisir le projet manuellement.{' '}
              <Button variant="plain" onClick={() => void simulations.refetch()}>
                Réessayer
              </Button>
            </Alert>
          )}
          <DemandForm
            defaults={demandDefaults()}
            simulations={simulations.data ?? []}
            submitLabel="Soumettre la demande"
            onSubmit={async (payload) => {
              await create.mutateAsync({
                ...payload,
                matching_mode: 'direct',
                selected_engineer_id: engineer.id,
              })
            }}
          />
        </>
      )}
    </Dialog>
  )
}
