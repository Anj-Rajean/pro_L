import { useQuery } from '@tanstack/react-query'
import { ArrowLeft, SlidersHorizontal } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { Button } from '@/components/ui/Button'
import { cardClass } from '@/components/ui/card'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { Toolbar, ToolbarSelect } from '@/components/ui/Toolbar'
import { api } from '@/lib/api'
import { cn } from '@/lib/cn'
import { includesAll } from '@/lib/text'

import { EngineerProfile, ProfileRow } from './EngineerProfile'
import { ProjectDialog } from './ProjectDialog'
import type { PublicEngineer } from './matchingTypes'

function options(values: (string | null)[]) {
  return [...new Set(values.filter((v): v is string => !!v))]
    .sort((a, b) => a.localeCompare(b, 'fr'))
    .map((value) => ({ value, label: value }))
}

// L’API renvoie des pages de 20 profils. Les filtres, le tri et le compteur portent sur l’ensemble.
async function profiles(signal: AbortSignal) {
  const result = new Map<string, PublicEngineer>()
  for (let page = 1; ; page++) {
    const rows = await api<PublicEngineer[]>('/matching/engineers', { query: { page }, signal })
    const count = result.size
    for (const row of rows) result.set(row.id, row)
    if (rows.length < 20 || result.size === count) return [...result.values()]
  }
}
const empty = { q: '', region: '', specialty: '', availability: '' }
function experience(p: PublicEngineer) {
  return Number.isFinite(p.years_experience) ? p.years_experience : -1
}
function free(p: PublicEngineer) {
  return p.availability === 'available' ? Math.max(0, p.capacity - p.open_requests) : 0
}

export function EngineerDirectoryPage() {
  const [filters, filter] = useState(empty)
  const [sort, setSort] = useState('availability')
  const [expanded, expand] = useState(false)
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const selected = params.get('profil')
  const position = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (selected) window.scrollTo(0, 0)
    else if (position.current !== undefined) window.scrollTo(0, position.current)
  }, [selected])
  const [recipient, setRecipient] = useState<PublicEngineer>()
  const query = useQuery({
    queryKey: ['matching', 'directory', 'all'],
    queryFn: ({ signal }) => profiles(signal),
  })
  const data = (query.data ?? []).filter((p) => p.verified && free(p) > 0)
  const active = data.find((p) => p.id === selected)
  const rows = data
    .filter(
      (p) =>
        includesAll(filters.q, p.name, p.specialization) &&
        (!filters.region || p.region === filters.region) &&
        (!filters.specialty || p.specialization === filters.specialty) &&
        (!filters.availability || p.open_requests === 0),
    )
    .sort(
      (a, b) =>
        (sort === 'experience' ? experience(b) - experience(a) : free(b) - free(a)) ||
        a.name.localeCompare(b.name, 'fr'),
    )
  const filtered = Object.values(filters).some(Boolean)
  const error = query.isError && <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  if (selected)
    return (
      <div className="mx-auto flex max-w-4xl flex-col gap-4">
        <Button
          className="self-start"
          variant="plain"
          icon={<ArrowLeft className="size-4" aria-hidden />}
          onClick={() => {
            if (position.current !== undefined) void navigate(-1)
            else void navigate('/ingenieurs', { replace: true })
          }}
        >
          Retour à la liste
        </Button>
        {query.isPending ? (
          <PageSkeleton />
        ) : (
          error ||
          (active ? (
            <EngineerProfile key={active.id} profile={active} onPresent={() => setRecipient(active)} />
          ) : (
            <EmptyState
              title="Ce profil n’est plus disponible"
              description="Revenez à la liste pour choisir un autre ingénieur."
            />
          ))
        )}
        {recipient && <ProjectDialog engineer={recipient} onClose={() => setRecipient(undefined)} />}
      </div>
    )
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Trouver un ingénieur"
        description="Consultez les profils vérifiés et disponibles pour votre projet."
      />
      <Toolbar search={filters.q} onSearch={(q) => filter({ ...filters, q })} placeholder="Nom ou spécialité">
        <Button
          icon={<SlidersHorizontal className="size-4" aria-hidden />}
          variant="secondary"
          aria-expanded={expanded}
          aria-controls="directory-filters"
          onClick={() => expand(!expanded)}
        >
          Filtres
        </Button>
        <ToolbarSelect
          label="Trier par"
          value={sort}
          onChange={setSort}
          options={[
            { value: 'availability', label: 'Disponibilité' },
            { value: 'experience', label: 'Expérience' },
          ]}
        />
      </Toolbar>
      <div
        id="directory-filters"
        hidden={!expanded}
        className={expanded ? 'grid gap-3 sm:grid-cols-3 [&_select]:w-full' : ''}
      >
        <ToolbarSelect
          label="Région d’intervention"
          value={filters.region}
          options={[{ value: '', label: 'Toutes les régions' }, ...options(data.map((p) => p.region))]}
          onChange={(region) => filter({ ...filters, region })}
        />
        <ToolbarSelect
          label="Spécialité"
          value={filters.specialty}
          options={[
            { value: '', label: 'Toutes les spécialités' },
            ...options(data.map((p) => p.specialization)),
          ]}
          onChange={(specialty) => filter({ ...filters, specialty })}
        />
        <ToolbarSelect
          label="Disponibilité"
          value={filters.availability}
          options={[
            { value: '', label: 'Tous les disponibles' },
            { value: 'free', label: 'Sans demande en cours' },
          ]}
          onChange={(availability) => filter({ ...filters, availability })}
        />
      </div>
      {query.isPending ? (
        <PageSkeleton />
      ) : (
        error || (
          <>
            <div className="text-footnote text-label-2 flex items-center justify-between">
              <span role="status">
                {rows.length} résultat{rows.length > 1 ? 's' : ''}
              </span>
              {filtered && (
                <Button variant="plain" size="sm" onClick={() => filter(empty)}>
                  Réinitialiser
                </Button>
              )}
            </div>
            <section
              aria-label="Annuaire des ingénieurs"
              className={cn(cardClass, 'divide-separator divide-y overflow-hidden')}
            >
              {rows.length === 0 ? (
                <EmptyState
                  title={
                    filtered
                      ? 'Aucun profil ne correspond à votre recherche'
                      : 'Aucun ingénieur disponible pour le moment'
                  }
                />
              ) : (
                rows.map((p) => (
                  <ProfileRow
                    key={p.id}
                    profile={p}
                    onOpen={() => {
                      position.current = window.scrollY
                    }}
                  />
                ))
              )}
            </section>
          </>
        )
      )}
    </div>
  )
}
