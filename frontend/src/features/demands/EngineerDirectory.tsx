import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Search, SearchX, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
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
  const filtered = !!(q || region)
  const clearFilters = () => {
    setQ('')
    setRegion('')
    setPage(1)
  }
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <section className="bg-surface border-separator rounded-2xl border p-5 shadow-sm">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-semibold">
            <Search className="text-accent size-5" aria-hidden="true" /> Rechercher un profil
          </h2>
          {filtered && (
            <Button
              variant="plain"
              size="sm"
              icon={<RotateCcw className="size-4" aria-hidden="true" />}
              onClick={clearFilters}
            >
              Réinitialiser
            </Button>
          )}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Nom ou spécialité"
            placeholder="Ex. structure, génie civil…"
            value={q}
            onChange={(event) => {
              setQ(event.target.value)
              setPage(1)
            }}
          />
          <Input
            label="Région d’intervention"
            placeholder="Ex. Analamanga"
            value={region}
            onChange={(event) => {
              setRegion(event.target.value)
              setPage(1)
            }}
          />
        </div>
      </section>
      {engineers.isPending && (
        <p role="status" className="text-label-2 py-6 text-center text-sm">
          Recherche des ingénieurs…
        </p>
      )}
      {engineers.error ? <Alert>{errorMessage(engineers.error)}</Alert> : null}
      {engineers.data?.length === 0 && (
        <div
          role="status"
          className="border-separator bg-surface rounded-2xl border border-dashed p-8 text-center"
        >
          <SearchX aria-hidden="true" className="text-accent mx-auto mb-3 size-7" />
          <p className="font-semibold">
            {page > 1
              ? 'Fin des résultats'
              : filtered
                ? 'Aucun profil ne correspond à votre recherche'
                : 'Aucun ingénieur disponible pour le moment'}
          </p>
          <p className="text-label-2 mt-2 text-sm">
            {page > 1
              ? 'Revenez à la page précédente pour consulter les profils.'
              : filtered
                ? 'Essayez une autre spécialité ou élargissez la zone de recherche.'
                : 'Vous pouvez soumettre votre demande et choisir un ingénieur plus tard.'}
          </p>
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {engineers.data?.map((engineer) => (
          <EngineerCard key={engineer.id} engineer={engineer} selected={selected === engineer.id}>
            {onSelect ? (
              <Button
                fullWidth
                variant={selected === engineer.id ? 'primary' : 'secondary'}
                aria-pressed={selected === engineer.id}
                onClick={() => onSelect(engineer.id)}
              >
                {selected === engineer.id ? 'Ingénieur sélectionné' : 'Choisir cet ingénieur'}
              </Button>
            ) : (
              <Link
                className={buttonClass('primary', 'md', 'w-full gap-2 text-sm')}
                to={`/demandes/nouvelle?engineer=${engineer.id}`}
              >
                Présenter mon projet <ArrowRight aria-hidden="true" className="size-4" />
              </Link>
            )}
          </EngineerCard>
        ))}
      </div>
      {(page > 1 || (engineers.data?.length ?? 0) >= 20) && (
        <nav aria-label="Pages de l’annuaire" className="flex flex-wrap items-center justify-center gap-3">
          <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Précédent
          </Button>
          <span className="text-label-2 text-sm">Page {page}</span>
          <Button
            variant="secondary"
            disabled={(engineers.data?.length ?? 0) < 20}
            onClick={() => setPage(page + 1)}
          >
            Suivant
          </Button>
        </nav>
      )}
    </div>
  )
}
export function EngineerDirectoryPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Trouver un ingénieur"
        description="Comparez les profils vérifiés et présentez votre projet à un ingénieur disponible dans votre région."
      />
      <EngineerDirectory />
    </div>
  )
}
