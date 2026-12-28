import { useQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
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
  const place = [detail?.address, detail?.city, detail?.region].filter(Boolean).join(', ')
  const years = detail?.years_experience
  const optional: [string, string | null | undefined][] = [
    ['Adresse', place],
    ['Spécialité', detail?.specialization],
    ['Qualification', detail?.qualification],
    ['Expérience', years ? `${years} an${years > 1 ? 's' : ''}` : null],
  ]
  const rows: [string, ReactNode][] = [
    [
      'E-mail',
      <a className="text-accent hover:underline" href={`mailto:${person.email}`}>
        {person.email}
      </a>,
    ],
    [
      'Téléphone',
      person.phone ? (
        <a className="text-accent hover:underline" href={`tel:${person.phone}`}>
          {person.phone}
        </a>
      ) : (
        <span className="text-label-2">Non renseigné</span>
      ),
    ],
    ...optional.filter((row): row is [string, string] => Boolean(row[1])),
  ]
  return (
    <>
      <Button
        variant="plain"
        size="sm"
        onClick={(e) => {
          e.stopPropagation()
          setOpen(true)
        }}
        aria-label={`Voir ${kind === 'client' ? 'le client' : 'l’ingénieur'} ${person.first_name} ${person.last_name}`}
      >
        {person.first_name} {person.last_name}
      </Button>
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={`${person.first_name} ${person.last_name}`}
        size="sm"
        description={kind === 'client' ? 'Client' : 'Ingénieur'}
      >
        <dl className="divide-separator divide-y">
          {rows.map(([label, value]) => (
            <div key={label} className="text-body flex min-h-12 items-center justify-between gap-6 py-2">
              <dt className="text-label-2 shrink-0">{label}</dt>
              <dd className="min-w-0 text-right break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {query.isError ? <Alert>Les autres informations ne sont pas disponibles.</Alert> : null}
      </Dialog>
    </>
  )
}
