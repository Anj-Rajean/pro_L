import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { PersonDetailsButton } from '../demands/PersonDetailsButton'
import { ProjectEditDialog, ProjectCancelDialog } from './ProjectDialogs'
import { HardHat, LayoutGrid, List } from 'lucide-react'
import { Link, useNavigate } from 'react-router'

import { buttonClass } from '@/components/ui/Button'
import { cardClass, cardHover } from '@/components/ui/card'
import { DataTable } from '@/components/ui/DataTable'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { Segmented } from '@/components/ui/Segmented'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { paramTabs } from '@/components/ui/paramTabs'
import { TabNav } from '@/components/ui/TabNav'
import { NoMatch, Toolbar, ToolbarSelect } from '@/components/ui/Toolbar'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { formatDate, formatRelative } from '@/lib/format'
import { includesAll } from '@/lib/text'
import { useUrlParams } from '@/lib/useUrlParams'

import { formatAr, formatPercent, PROJECT_STATUS } from '../business/labels'
import { useDemands, useProjects } from '../business/queries'
import { ProgressBar, StatusBadge } from '../business/StatusBadge'
import { contractGap } from '../business/journey'
import type { ProjectSummary } from '../business/types'
import { ProjectCover } from './ProjectCover'

const FILTERS: Record<string, string[]> = {
  preparation: ['planifie'],
  en_cours: ['en_cours'],
  suspendus: ['suspendu'],
  termines: ['termine', 'receptionne', 'cloture'],
  annules: ['annule'],
}
const SORTS: Record<string, { label: string; compare: (a: ProjectSummary, b: ProjectSummary) => number }> = {
  '': {
    label: 'Mis à jour récemment',
    compare: (a, b) => b.last_activity_at.localeCompare(a.last_activity_at),
  },
  creation: { label: 'Plus récents', compare: (a, b) => b.created_at.localeCompare(a.created_at) },
  avancement: { label: 'Avancement décroissant', compare: (a, b) => b.progress - a.progress },
}
/** Retard, suspension ou réception attendue. */
const needsAttention = (p: ProjectSummary) =>
  p.status !== 'annule' && (p.late_tasks > 0 || ['suspendu', 'termine'].includes(p.status))

function ProjectCard({ project: p, isClient }: { project: ProjectSummary; isClient: boolean }) {
  const person = isClient ? p.engineer : p.client
  return (
    <Link
      to={`/projets/${p.id}`}
      className={cn(cardClass, cardHover, 'flex h-full flex-col overflow-hidden')}
    >
      <ProjectCover project={p} className="h-44 w-full" />
      <div className="flex flex-1 flex-col gap-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-footnote text-label-2">
            {p.reference} · {p.city}
          </span>
          <StatusBadge map={PROJECT_STATUS} status={p.status} />
        </div>
        <h2 className="text-headline font-semibold break-words">{p.name}</h2>
        <div className="flex items-center gap-3">
          <ProgressBar value={p.progress} label={`Avancement de ${p.name}`} />
          <span className="font-semibold whitespace-nowrap tabular-nums">
            {p.progress_available === false ? 'À planifier' : formatPercent(p.progress)}
          </span>
        </div>
        <dl className="text-footnote grid grid-cols-2 gap-3">
          {(
            [
              ['Étape actuelle', p.current_stage ?? '—'],
              ['Fin prévisionnelle', formatDate(p.planned_end_date)],
              ['Échéance contractuelle', formatDate(p.contract_end_date ?? null)],
              ['Budget du devis', formatAr(p.budget)],
              [isClient ? 'Ingénieur' : 'Client', `${person.first_name} ${person.last_name}`],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-label-2">{label}</dt>
              <dd className="text-body break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-footnote text-label-2 mt-auto">
          {p.late_tasks ? (
            <span className="text-danger font-semibold">
              {p.late_tasks} échéance{p.late_tasks > 1 ? 's' : ''} dépassée{p.late_tasks > 1 ? 's' : ''}{' '}
              ·{' '}
            </span>
          ) : null}
          Mise à jour {formatRelative(p.last_activity_at)}
        </p>
      </div>
    </Link>
  )
}

export function ProjectsPage() {
  const { user, can } = useAuth()
  const navigate = useNavigate()
  const query = useProjects()
  const [editing, setEditing] = useState<string | null>(null)
  const [canceling, setCanceling] = useState<ProjectSummary | null>(null)
  const actions = (p: ProjectSummary) => (
    <div className="flex flex-wrap gap-2">
      {p.can_edit_dates ? (
        <Button
          variant="secondary"
          size="sm"
          onClick={(e) => {
            e.stopPropagation()
            setEditing(p.id)
          }}
        >
          Paramètres du projet
        </Button>
      ) : null}
      {p.can_cancel ? (
        <Button
          variant="plain"
          size="sm"
          onClick={(e) => {
            e.stopPropagation()
            setCanceling(p)
          }}
        >
          Annuler le projet
        </Button>
      ) : null}
    </div>
  )
  const [params, update] = useUrlParams()
  const isClient = user?.role_kind === 'CLIENT'
  const canReadDemands = isClient && can('demands.read_own')
  const demands = useDemands('', canReadDemands)
  const hasDemands = canReadDemands && Boolean(demands.data?.length)
  const get = (key: string) => params.get(key) ?? ''
  const set = (key: string, value: string) =>
    update((next) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })
  const all = query.data ?? []
  const { active, items } = paramTabs(params, 'statut', [
    { key: '', label: 'Tous' },
    { key: 'preparation', label: 'En préparation' },
    { key: 'en_cours', label: 'En cours' },
    { key: 'suspendus', label: 'Suspendus' },
    { key: 'termines', label: 'Terminés' },
    { key: 'annules', label: 'Annulés' },
    { key: 'surveiller', label: 'À surveiller' },
  ])
  const count = (key: string) => all.filter((p) => FILTERS[key]?.includes(p.status)).length
  const cities = [...new Set(all.map((p) => p.city))].sort((a, b) => a.localeCompare(b, 'fr'))
  const person = (p: ProjectSummary) => (isClient ? p.engineer : p.client)
  const shown = all
    .filter(
      (p) =>
        (!active || (active === 'surveiller' ? needsAttention(p) : FILTERS[active]?.includes(p.status))) &&
        (!get('ville') || p.city === get('ville')) &&
        includesAll(get('q'), p.reference, p.name, p.city, person(p).first_name, person(p).last_name),
    )
    .sort((SORTS[get('tri')] ?? SORTS[''])?.compare)
  // Jakob : une liste comparable par défaut, avec accès direct aux actions.
  const list = get('vue') !== 'grille'
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={isClient ? 'Mes projets' : 'Projets'}
        description="Vos constructions, du planning à la réception."
        actions={
          can('demands.create') && !(canReadDemands && demands.isPending) ? (
            <Link to={hasDemands ? '/demandes' : '/demandes/nouvelle'} className={buttonClass('secondary')}>
              {hasDemands ? 'Voir mes demandes' : 'Faire une demande'}
            </Link>
          ) : null
        }
      />
      {query.isPending ? (
        <PageSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : all.length === 0 ? (
        <EmptyState
          icon={<HardHat className="size-8" aria-hidden="true" />}
          title="Aucun projet"
          description="Un projet naît quand le client accepte un devis."
        />
      ) : (
        <>
          <MetricGrid label="Résumé des projets">
            <MetricCard label="En cours" value={count('en_cours')} to="?statut=en_cours" />
            <MetricCard label="En préparation" value={count('preparation')} to="?statut=preparation" />
            <MetricCard label="Terminés" value={count('termines')} to="?statut=termines" />
            <MetricCard
              label="À surveiller"
              value={all.filter(needsAttention).length}
              detail="Retard, suspension ou réception"
              to="?statut=surveiller"
            />
          </MetricGrid>
          <TabNav label="Filtrer les projets" items={items} />
          <Toolbar search={get('q')} onSearch={(v) => set('q', v)} placeholder="Rechercher un projet">
            {cities.length > 1 ? (
              <ToolbarSelect
                label="Localisation"
                value={get('ville')}
                onChange={(v) => set('ville', v)}
                options={[
                  { value: '', label: 'Toutes les villes' },
                  ...cities.map((c) => ({ value: c, label: c })),
                ]}
              />
            ) : null}
            <ToolbarSelect
              label="Trier par"
              value={get('tri')}
              onChange={(v) => set('tri', v)}
              options={Object.entries(SORTS).map(([value, { label }]) => ({ value, label }))}
            />
            <Segmented
              label="Affichage"
              value={list ? '' : 'grille'}
              onChange={(v) => set('vue', v)}
              options={[
                {
                  value: 'grille',
                  label: 'Grille',
                  icon: <LayoutGrid className="size-4" aria-hidden="true" />,
                },
                { value: '', label: 'Liste', icon: <List className="size-4" aria-hidden="true" /> },
              ]}
            />
          </Toolbar>
          {shown.length === 0 ? (
            <NoMatch
              onReset={() => update((next) => ['q', 'ville', 'statut'].forEach((k) => next.delete(k)))}
            />
          ) : list ? (
            <DataTable
              caption="Projets"
              rows={shown}
              rowKey={(p) => p.id}
              onRowClick={(p) => void navigate(`/projets/${p.id}`)}
              columns={[
                {
                  key: 'nom',
                  header: 'Projet',
                  cell: (p) => (
                    <>
                      <Link
                        to={`/projets/${p.id}`}
                        className="text-accent font-semibold break-words hover:underline"
                      >
                        {p.name}
                      </Link>
                      <span className="text-footnote text-label-2 block">
                        {p.reference} · {p.city}
                      </span>
                      {p.late_tasks > 0 && p.status !== 'annule' ? (
                        <span className="text-danger text-footnote">
                          {p.late_tasks} échéance{p.late_tasks > 1 ? 's' : ''} dépassée
                          {p.late_tasks > 1 ? 's' : ''}
                        </span>
                      ) : null}
                    </>
                  ),
                },
                {
                  key: 'contact',
                  header: isClient ? 'Ingénieur' : 'Client',
                  hideBelow: 'lg',
                  cell: (p) => (
                    <PersonDetailsButton
                      requestId={p.request_id}
                      person={person(p)}
                      kind={isClient ? 'engineer' : 'client'}
                    />
                  ),
                },
                {
                  key: 'avancement',
                  header: 'Avancement',
                  hideBelow: 'sm',
                  className: 'tabular-nums',
                  cell: (p) => (
                    <div className="flex items-center gap-2">
                      <ProgressBar value={p.progress} label={`Avancement de ${p.name}`} />
                      <span className="whitespace-nowrap">
                        {p.progress_available === false ? 'À planifier' : formatPercent(p.progress)}
                      </span>
                    </div>
                  ),
                },
                {
                  key: 'fin',
                  header: 'Dates prévues',
                  hideBelow: 'md',
                  cell: (p) => (
                    <span className="text-footnote">
                      Début : {formatDate(p.start_date)}
                      <br />
                      Fin : {formatDate(p.planned_end_date)}
                      {(p.contract_gap_days ?? 0) > 0 && (
                        <span className="text-danger block">{contractGap(p)}</span>
                      )}
                    </span>
                  ),
                },
                {
                  key: 'statut',
                  header: 'Statut',
                  cell: (p) => <StatusBadge map={PROJECT_STATUS} status={p.status} />,
                },
                // Sur mobile, ces actions restent dans la page du projet.
                { key: 'actions', header: 'Actions', hideBelow: 'md', cell: actions },
              ]}
            />
          ) : (
            <ul className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((p) => (
                <li key={p.id} className="min-w-0">
                  <ProjectCard project={p} isClient={isClient} />
                  <div className="mt-2">{actions(p)}</div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {editing ? <ProjectEditDialog id={editing} onClose={() => setEditing(null)} /> : null}
      {canceling ? <ProjectCancelDialog project={canceling} onClose={() => setCanceling(null)} /> : null}
    </div>
  )
}
