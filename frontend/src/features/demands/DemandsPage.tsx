import { ChevronDown, ClipboardList } from 'lucide-react'
import { Link, useNavigate } from 'react-router'

import { Avatar } from '@/components/ui/Avatar'
import { buttonClass } from '@/components/ui/Button'
import { cardClass } from '@/components/ui/card'
import { DataTable, type Column } from '@/components/ui/DataTable'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { paramTabs } from '@/components/ui/paramTabs'
import { TabNav } from '@/components/ui/TabNav'
import { NoMatch, Toolbar } from '@/components/ui/Toolbar'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { formatDateTime, formatRelative } from '@/lib/format'
import { includesAll } from '@/lib/text'
import { useMediaQuery } from '@/lib/useMediaQuery'
import { useUrlParams } from '@/lib/useUrlParams'

import { ConstructionStepper } from '../business/ConstructionStepper'
import { demandAction, journeyOf, type NextAction } from '../business/journey'
import { constructionLabel, DEMAND_STATUS, formatNumber, levelsLabel } from '../business/labels'
import { useDemands, useProjects, useQuotes } from '../business/queries'
import { PersonDetailsButton } from './PersonDetailsButton'
import { StatusBadge } from '../business/StatusBadge'
import { MODES } from './matchingTypes'
import type { DemandSummary, Person } from '../business/types'

const name = (p: Person) => `${p.first_name} ${p.last_name}`

function ActionLink({ action }: { action: NextAction }) {
  return (
    <Link
      to={action.to}
      className={
        action.expected
          ? buttonClass('emphasis', 'sm')
          : 'text-accent inline-flex items-center font-semibold whitespace-nowrap hover:underline max-md:min-h-11'
      }
    >
      {action.label}
    </Link>
  )
}

/** Petit écran : une carte par demande, à la place du tableau. */
function DemandCard({
  demand,
  action,
  hasProject,
}: {
  demand: DemandSummary
  action: NextAction
  hasProject: boolean
}) {
  const { user } = useAuth()
  return (
    <article className={cn(cardClass, 'flex flex-col gap-4 p-5')}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-footnote text-label-2 tabular-nums">{demand.reference}</span>
        <StatusBadge map={DEMAND_STATUS} status={demand.status} />
      </div>
      <div>
        <h2 className="text-headline font-semibold break-words">
          <Link to={`/demandes/${demand.id}`}>{demand.title}</Link>
          <p className="text-sm">
            {MODES.find((mode) => mode.value === demand.matching_mode)?.title ?? 'Choix direct'}
          </p>
        </h2>
        <p className="text-footnote text-label-2">
          {demand.city} · {formatNumber(demand.surface)} m² · {levelsLabel(demand.levels)}
        </p>
      </div>
      {user?.role_kind !== 'CLIENT' ? (
        <div className="flex items-center gap-2">
          <span className="text-label-2 text-footnote">Client</span>
          <PersonDetailsButton requestId={demand.id} person={demand.client} kind="client" />
        </div>
      ) : null}
      {demand.engineer && user?.role_kind !== 'ENGINEER' ? (
        <p className="text-body flex items-center gap-2">
          <Avatar firstName={demand.engineer.first_name} lastName={demand.engineer.last_name} size="sm" />
          <PersonDetailsButton requestId={demand.id} person={demand.engineer} kind="engineer" />
        </p>
      ) : null}
      <details className="group text-footnote">
        <summary className="text-label-2 flex min-h-11 cursor-pointer list-none items-center gap-1.5">
          <ChevronDown
            className="size-4 -rotate-90 transition-transform group-open:rotate-0"
            aria-hidden="true"
          />
          Voir le parcours
        </summary>
        <ConstructionStepper
          label={`Parcours de ${demand.title}`}
          steps={journeyOf(demand, true, hasProject ? { status: 'en_cours' } : undefined).slice(1)}
        />
      </details>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-footnote text-label-2">Mise à jour {formatRelative(demand.updated_at)}</span>
        <ActionLink action={action} />
      </div>
    </article>
  )
}

export function DemandsPage() {
  const { user, can } = useAuth()
  const navigate = useNavigate()
  const [params, update] = useUrlParams()
  const compact = useMediaQuery('(max-width: 47.99rem)')
  const isClient = user?.role_kind === 'CLIENT'
  const { active, items } = paramTabs(params, 'statut', [
    { key: '', label: 'Toutes' },
    { key: 'ouvertes', label: 'En cours' },
    ...(can('demands.assign') ? [{ key: 'soumise', label: 'À affecter' }] : []),
    { key: 'devis', label: 'Devis transmis' },
    { key: 'acceptee', label: 'Acceptées' },
    { key: 'non_faisable', label: 'Non faisables' },
    { key: 'annulee', label: 'Annulées' },
  ])
  const query = useDemands(active)
  // Le client voit directement le devis ou le projet issu de sa demande.
  const quotes = useQuotes(isClient && can('quotes.read_own'))
  const projects = useProjects(isClient && can('projects.read_own'))
  const records = { quotes: quotes.data ?? [], projects: projects.data ?? [] }
  const q = params.get('q') ?? ''
  const rows = query.data?.filter((d) =>
    includesAll(
      q,
      d.reference,
      d.title,
      d.city,
      isClient ? null : name(d.client),
      d.engineer && name(d.engineer),
    ),
  )
  const search = (value: string) =>
    update((next) => {
      if (value) next.set('q', value)
      else next.delete('q')
    })

  const columns: Column<DemandSummary>[] = [
    {
      key: 'reference',
      header: 'Demande',
      cell: (d) => (
        <>
          <Link to={`/demandes/${d.id}`} className="text-accent font-semibold break-words hover:underline">
            {d.title}
          </Link>
          <span className="text-footnote text-label-2 block">
            {d.reference} · {d.city}
          </span>
        </>
      ),
    },
    {
      key: 'construction',
      header: 'Construction',
      hideBelow: 'lg',
      cell: (d) => (
        <>
          {formatNumber(d.surface)} m² · {levelsLabel(d.levels)}
          <span className="text-footnote text-label-2 block">{constructionLabel(d.construction_type)}</span>
        </>
      ),
    },
    ...(isClient
      ? []
      : [
          {
            key: 'client',
            header: 'Client',
            cell: (d: DemandSummary) => (
              <PersonDetailsButton requestId={d.id} person={d.client} kind="client" />
            ),
            hideBelow: 'md' as const,
          },
        ]),
    ...(user?.role_kind !== 'ENGINEER'
      ? [
          {
            key: 'engineer',
            header: 'Ingénieur',
            hideBelow: 'lg' as const,
            cell: (d: DemandSummary) =>
              d.engineer ? (
                <PersonDetailsButton requestId={d.id} person={d.engineer} kind="engineer" />
              ) : (
                'À affecter'
              ),
          },
        ]
      : []),
    {
      key: 'created_at',
      header: 'Déposée le',
      className: 'whitespace-nowrap',
      hideBelow: 'lg',
      cell: (d) => formatDateTime(d.created_at),
    },
    {
      key: 'visit',
      header: 'Visite',
      hideBelow: 'lg',
      cell: (d) => (d.visit_planned_at ? formatDateTime(d.visit_planned_at) : '—'),
    },
    { key: 'status', header: 'Statut', cell: (d) => <StatusBadge map={DEMAND_STATUS} status={d.status} /> },
    ...(isClient
      ? [
          {
            key: 'action',
            header: 'Suite',
            cell: (d: DemandSummary) => <ActionLink action={demandAction(d, records)} />,
          },
        ]
      : []),
  ]
  const none = (
    <EmptyState
      icon={<ClipboardList className="size-8" aria-hidden="true" />}
      title={active ? 'Aucune demande dans cette catégorie' : 'Aucune demande'}
      description={
        can('demands.create') && !active
          ? 'Déposez une demande pour qu’un ingénieur étudie votre projet.'
          : undefined
      }
    />
  )
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={isClient ? 'Mes demandes' : 'Demandes de construction'}
        description={
          isClient
            ? 'Retrouvez vos demandes de construction et suivez leur traitement.'
            : user?.role_kind === 'ENGINEER'
              ? 'Les demandes dont vous êtes l’ingénieur responsable.'
              : 'Toutes les demandes : affectez un ingénieur aux nouvelles demandes.'
        }
        actions={
          can('demands.create') ? (
            <Link to="/demandes/nouvelle" className={buttonClass('emphasis')}>
              Nouvelle demande
            </Link>
          ) : null
        }
      />
      <TabNav label="Filtrer les demandes" items={items} />
      <Toolbar search={q} onSearch={search} placeholder="Rechercher une demande" />
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data?.length && !rows?.length ? (
        <NoMatch onReset={() => search('')} />
      ) : compact && isClient ? (
        query.isPending ? (
          <PageSkeleton />
        ) : rows?.length ? (
          <ul className="flex flex-col gap-4">
            {rows.map((d) => (
              <li key={d.id}>
                <DemandCard
                  demand={d}
                  action={demandAction(d, records)}
                  hasProject={records.projects.some((p) => p.request_id === d.id)}
                />
              </li>
            ))}
          </ul>
        ) : (
          none
        )
      ) : (
        <DataTable
          caption="Demandes de construction"
          columns={columns}
          rows={rows}
          rowKey={(d) => d.id}
          loading={query.isPending}
          onRowClick={(d) => void navigate(`/demandes/${d.id}`)}
          empty={none}
        />
      )}
    </div>
  )
}
