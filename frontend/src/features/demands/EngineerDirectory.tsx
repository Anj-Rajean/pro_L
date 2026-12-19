import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { PageHeader } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'

import { EngineerCard } from './MatchingSection'
import type { PublicEngineer } from './matchingTypes'

export function EngineerDirectory({
  selected,
  onSelect,
}: {
  selected?: string
  onSelect?: (id: string) => void
}) {
  const [q, setQ] = useState('')
  const [region, setRegion] = useState('')
  const [page, setPage] = useState(1)
  const engineers = useQuery({
    queryKey: ['matching', 'directory', q, region, page],
    queryFn: () => api<PublicEngineer[]>('/matching/engineers', { query: { q, region, page } }),
  })
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Nom ou spécialité"
          value={q}
          onChange={(event) => {
            setQ(event.target.value)
            setPage(1)
          }}
        />
        <Input
          label="Région d’intervention"
          value={region}
          onChange={(event) => {
            setRegion(event.target.value)
            setPage(1)
          }}
        />
      </div>
      {engineers.error ? <Alert>{errorMessage(engineers.error)}</Alert> : null}
      {engineers.data?.length === 0 ? (
        <p>
          Aucun professionnel vérifié et disponible. Vous pouvez soumettre votre demande et choisir
          ultérieurement.
        </p>
      ) : null}
      <div className="grid gap-4 md:grid-cols-2">
        {engineers.data?.map((engineer) => (
          <EngineerCard key={engineer.id} engineer={engineer}>
            {onSelect ? (
              <Button
                variant={selected === engineer.id ? 'primary' : 'secondary'}
                aria-pressed={selected === engineer.id}
                onClick={() => onSelect(engineer.id)}
              >
                {selected === engineer.id ? 'Ingénieur sélectionné' : 'Choisir cet ingénieur'}
              </Button>
            ) : (
              <Link to={`/demandes/nouvelle?engineer=${engineer.id}`}>
                Présenter mon projet à cet ingénieur
              </Link>
            )}
          </EngineerCard>
        ))}
      </div>
      <div className="flex gap-3">
        <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
          Précédent
        </Button>
        <span>Page {page}</span>
        <Button
          variant="secondary"
          disabled={(engineers.data?.length ?? 0) < 20}
          onClick={() => setPage(page + 1)}
        >
          Suivant
        </Button>
      </div>
    </div>
  )
}
export function EngineerDirectoryPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Trouver un ingénieur"
        description="Professionnels actifs, vérifiés et disponibles. Les informations affichées proviennent de leur profil professionnel."
      />
      <EngineerDirectory />
    </div>
  )
}
