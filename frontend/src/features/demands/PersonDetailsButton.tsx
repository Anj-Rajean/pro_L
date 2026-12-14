import { useQuery } from '@tanstack/react-query'
import { Mail, Phone, UserRound } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FactList } from '@/components/ui/FactList'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import type { Person } from '../business/types'

type Details = Person & {
  address: string | null
  city: string | null
  region: string | null
  specialization: string | null
  qualification: string | null
  years_experience: number | null
}

export function PersonDetailsButton({
  requestId,
  person,
  kind,
}: {
  requestId: string
  person: Person
  kind: 'client' | 'engineer'
}) {
  const { user } = useAuth()
  const hidden =
    (user?.role_kind === 'CLIENT' && kind === 'client') ||
    (user?.role_kind === 'ENGINEER' && kind === 'engineer')
  const [open, setOpen] = useState(false)
  const query = useQuery({
    queryKey: ['demands', requestId, 'people', kind],
    queryFn: () => api<Details>(`/demands/${requestId}/people/${kind}`),
    enabled: open && !hidden,
  })
  const detail = query.data
  if (hidden) return null
  return (
    <>
      <Button
        variant="plain"
        size="sm"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
        icon={<UserRound className="size-4" />}
        aria-label={`Voir ${kind === 'client' ? 'le client' : 'l’ingénieur'} ${person.first_name} ${person.last_name}`}
      >
        {person.first_name} {person.last_name}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`${person.first_name} ${person.last_name}`}
        description={kind === 'client' ? 'Client du dossier' : 'Ingénieur responsable'}
      >
        <div className="flex flex-col gap-4">
          <a
            className="text-accent inline-flex items-center gap-2 font-semibold"
            href={`mailto:${person.email}`}
          >
            <Mail className="size-4" />
            {person.email}
          </a>
          {person.phone ? (
            <a
              className="text-accent inline-flex items-center gap-2 font-semibold"
              href={`tel:${person.phone}`}
            >
              <Phone className="size-4" />
              {person.phone}
            </a>
          ) : (
            <p className="text-label-2 text-body">Téléphone non renseigné.</p>
          )}
          {query.isError ? <Alert>Les informations complémentaires ne sont pas disponibles.</Alert> : null}
          {detail ? (
            <FactList
              facts={[
                ...(detail.address ? [['Adresse', detail.address] as [string, string]] : []),
                ...(detail.city ? [['Ville', detail.city] as [string, string]] : []),
                ...(detail.region ? [['Région', detail.region] as [string, string]] : []),
                ...(detail.specialization ? [['Spécialité', detail.specialization] as [string, string]] : []),
                ...(detail.qualification
                  ? [['Qualification', detail.qualification] as [string, string]]
                  : []),
                ...(detail.years_experience !== null
                  ? [['Expérience', `${detail.years_experience} ans`] as [string, string]]
                  : []),
              ]}
            />
          ) : null}
        </div>
      </Dialog>
    </>
  )
}
