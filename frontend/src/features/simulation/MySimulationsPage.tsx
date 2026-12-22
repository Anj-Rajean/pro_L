import { useState } from 'react'
import { plans } from '../architecture/models'
import { planFor } from '../architecture/recordPlan'
import { Calculator, LayoutGrid, List, Scale } from 'lucide-react'
import { Link } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
import { buttonClass } from '@/components/ui/Button'
import { cardClass, cardHover } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/Checkbox'
import { DataTable } from '@/components/ui/DataTable'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { Segmented } from '@/components/ui/Segmented'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { EmptyState, ErrorState } from '@/components/ui/States'
import { NoMatch, Toolbar, ToolbarSelect } from '@/components/ui/Toolbar'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'
import { includesAll } from '@/lib/text'
import { useUrlParams } from '@/lib/useUrlParams'
import { RecordHouse } from '../architecture/RecordHouse'

import {
  CONSTRUCTION_TYPES,
  constructionLabel,
  finishLabel,
  formatAr,
  formatNumber,
  levelsLabel,
} from '../business/labels'
import { useSimulations } from '../business/queries'
import type { Simulation } from '../business/types'
import { MAX_COMPARED, simulationName } from './compare'
import { SimulationActions } from './SimulationActions'

const DAY = 86_400_000
const SORTS: Record<string, { label: string; compare: (a: Simulation, b: Simulation) => number }> = {
  '': { label: 'Plus récentes', compare: (a, b) => b.created_at.localeCompare(a.created_at) },
  budget: { label: 'Budget croissant', compare: (a, b) => a.estimate.cost - b.estimate.cost },
  surface: { label: 'Surface croissante', compare: (a, b) => a.surface - b.surface },
}
const FILTERS = ['q', 'type', 'modele', 'periode']

function houseLabel(sim: Simulation) {
  const style = planFor(sim).style
  return sim.house_model ? style : `${style} (aperçu indicatif)`
}

function SimulationCard({
  sim,
  interactive,
  activate,
  compared,
  full,
  onCompare,
  canRequest,
}: {
  sim: Simulation
  interactive: boolean
  activate: () => void
  compared: boolean
  full: boolean
  onCompare: (id: string) => void
  canRequest: boolean
}) {
  return (
    <article className={cn(cardClass, cardHover, 'flex h-full flex-col', compared && 'border-accent')}>
      <div className="bg-surface-2 relative overflow-hidden rounded-t-[inherit]">
        <RecordHouse card interactive={interactive} record={sim} className="h-56 w-full" />
        {!interactive && typeof window.WebGL2RenderingContext !== 'undefined' && (
          <button
            type="button"
            className={cn(buttonClass('secondary', 'sm'), 'absolute right-2 bottom-2')}
            onClick={activate}
            aria-label={`Voir en 3D — ${simulationName(sim)}`}
          >
            Voir en 3D
          </button>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-4 p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-headline font-semibold break-words">
              <Link to={`/simulations/${sim.id}`} className="hover:text-accent">
                {simulationName(sim)}
              </Link>
            </h2>
            <p className="text-footnote text-label-2">
              {houseLabel(sim)} · {formatDate(sim.created_at)}
            </p>
          </div>
          <SimulationActions sim={sim} />
        </div>
        <p className="text-body text-label-2">
          {formatNumber(sim.surface)} m² · {levelsLabel(sim.levels)} · {sim.rooms} pièces · finition{' '}
          {finishLabel(sim.finish_level).toLowerCase()}
        </p>
        <dl className="flex flex-wrap justify-between gap-x-4 gap-y-2">
          <div>
            <dt className="text-footnote text-label-2">Budget estimé</dt>
            <dd className="text-title3 font-semibold tabular-nums">{formatAr(sim.estimate.cost)}</dd>
          </div>
          <div>
            <dt className="text-footnote text-label-2">Durée estimée</dt>
            <dd className="text-title3 font-semibold">{formatNumber(sim.estimate.duration_months)} mois</dd>
          </div>
        </dl>
        {sim.demands.length ? (
          <p className="text-footnote text-label-2">
            Utilisée pour{' '}
            {sim.demands.map((d, i) => (
              <span key={d.id}>
                {i ? ', ' : ''}
                <Link to={`/demandes/${d.id}`} className="text-accent font-semibold hover:underline">
                  {d.reference}
                </Link>
              </span>
            ))}
          </p>
        ) : null}
        <div className="mt-auto flex flex-col gap-3">
          <Checkbox
            label="Comparer"
            checked={compared}
            disabled={!compared && full}
            aria-label={`Comparer ${simulationName(sim)}`}
            onChange={() => onCompare(sim.id)}
          />
          <div className="flex flex-wrap gap-2">
            <Link to={`/simulations/${sim.id}`} className={buttonClass('secondary', 'sm')}>
              Voir les résultats
            </Link>
            {canRequest ? (
              <Link to={`/demandes/nouvelle?simulation=${sim.id}`} className={buttonClass('primary', 'sm')}>
                Créer une demande
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </article>
  )
}

export function MySimulationsPage() {
  const [activeId, setActiveId] = useState<string>()
  const query = useSimulations()
  const { can } = useAuth()
  const [params, update] = useUrlParams()
  const get = (key: string) => params.get(key) ?? ''
  const set = (key: string, value: string) =>
    update((next) => {
      if (value) next.set(key, value)
      else next.delete(key)
    })

  const all = query.data ?? []
  const compared = get('comparer')
    .split(',')
    .filter((id) => all.some((s) => s.id === id))
    .slice(0, MAX_COMPARED)
  const toggle = (id: string) =>
    set('comparer', (compared.includes(id) ? compared.filter((c) => c !== id) : [...compared, id]).join(','))
  const sort = SORTS[get('tri')] ?? SORTS['']
  const days = Number(get('periode'))
  const since = days ? new Date(new Date().getTime() - days * DAY).toISOString() : ''
  const shown = all
    .filter(
      (s) =>
        includesAll(
          get('q'),
          simulationName(s),
          s.region,
          planFor(s).style,
          constructionLabel(s.construction_type),
        ) &&
        (!get('modele') || planFor(s).name === get('modele')) &&
        (!get('type') || s.construction_type === get('type')) &&
        s.created_at >= since,
    )
    .sort(sort?.compare)
  const list = get('vue') === 'liste'
  const active = shown.find((s) => s.id === activeId) ?? shown[0]
  const card = (s: Simulation) => ({
    sim: s,
    interactive: s === active,
    activate: () => setActiveId(s.id),
    compared: compared.includes(s.id),
    full: compared.length >= MAX_COMPARED,
    onCompare: toggle,
    canRequest: can('demands.create'),
  })
  return (
    <div className="flex flex-col gap-6">
      <GridBackground />
      <PageHeader
        title="Mes simulations"
        description="Explorez différentes configurations pour votre future maison et retrouvez vos estimations."
        actions={
          all.length ? (
            <Link to="/simulation" className={buttonClass('primary')}>
              Nouvelle simulation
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
          icon={<Calculator className="size-8" aria-hidden="true" />}
          title="Aucune simulation"
          description="Estimez le coût de votre maison en quelques secondes."
          action={
            <Link to="/simulation" className={buttonClass('primary')}>
              Commencer une simulation
            </Link>
          }
        />
      ) : (
        <>
          <MetricGrid label="Résumé des simulations">
            <MetricCard label="Simulations" value={all.length} />
            <MetricCard
              label="Utilisées pour une demande"
              value={all.filter((s) => s.demands.length).length}
            />
            <MetricCard label="À comparer" value={`${compared.length} / ${MAX_COMPARED}`} />
          </MetricGrid>
          <Toolbar search={get('q')} onSearch={(v) => set('q', v)} placeholder="Rechercher une simulation">
            <ToolbarSelect
              label="Type de maison"
              value={get('modele')}
              onChange={(v) => set('modele', v)}
              options={[
                { value: '', label: 'Toutes les maisons' },
                ...plans.map((p) => ({ value: p.name, label: p.style })),
              ]}
            />
            <ToolbarSelect
              label="Type de construction"
              value={get('type')}
              onChange={(v) => set('type', v)}
              options={[{ value: '', label: 'Tous les types' }, ...CONSTRUCTION_TYPES]}
            />
            <ToolbarSelect
              label="Période"
              value={get('periode')}
              onChange={(v) => set('periode', v)}
              options={[
                { value: '', label: 'Toutes les dates' },
                { value: '30', label: '30 derniers jours' },
                { value: '365', label: '12 derniers mois' },
              ]}
            />
            <ToolbarSelect
              label="Trier par"
              value={get('tri')}
              onChange={(v) => set('tri', v)}
              options={Object.entries(SORTS).map(([value, { label }]) => ({ value, label }))}
            />
            <Segmented
              label="Affichage"
              value={list ? 'liste' : ''}
              onChange={(v) => set('vue', v)}
              options={[
                { value: '', label: 'Grille', icon: <LayoutGrid className="size-4" aria-hidden="true" /> },
                { value: 'liste', label: 'Liste', icon: <List className="size-4" aria-hidden="true" /> },
              ]}
            />
          </Toolbar>
          {shown.length === 0 ? (
            <NoMatch onReset={() => update((next) => FILTERS.forEach((key) => next.delete(key)))} />
          ) : list ? (
            <DataTable
              caption="Mes simulations"
              rows={shown}
              rowKey={(s) => s.id}
              columns={[
                {
                  key: 'nom',
                  header: 'Simulation',
                  cell: (s) => (
                    <>
                      <Link
                        to={`/simulations/${s.id}`}
                        className="text-accent font-semibold break-words hover:underline"
                      >
                        {simulationName(s)}
                      </Link>
                      <span className="text-footnote text-label-2 block">
                        {houseLabel(s)} · {formatDate(s.created_at)}
                      </span>
                    </>
                  ),
                },
                {
                  key: 'maison',
                  header: 'Maison',
                  hideBelow: 'md',
                  cell: (s) =>
                    `${formatNumber(s.surface)} m² · ${levelsLabel(s.levels)} · ${constructionLabel(s.construction_type)}`,
                },
                {
                  key: 'budget',
                  header: 'Budget estimé',
                  className: 'tabular-nums',
                  cell: (s) => formatAr(s.estimate.cost),
                },
                {
                  key: 'duree',
                  header: 'Durée',
                  hideBelow: 'md',
                  cell: (s) => `${formatNumber(s.estimate.duration_months)} mois`,
                },
                {
                  key: 'comparer',
                  header: 'Comparer',
                  hideBelow: 'sm',
                  cell: (s) => (
                    <input
                      type="checkbox"
                      className="accent-accent size-5"
                      aria-label={`Comparer ${simulationName(s)}`}
                      checked={compared.includes(s.id)}
                      disabled={!compared.includes(s.id) && compared.length >= MAX_COMPARED}
                      onChange={() => toggle(s.id)}
                    />
                  ),
                },
              ]}
            />
          ) : (
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((sim) => (
                <li key={sim.id} className="min-w-0">
                  <SimulationCard {...card(sim)} />
                </li>
              ))}
            </ul>
          )}
          {compared.length ? (
            <div
              role="status"
              className="glass glass-strong animate-toast-in sticky bottom-4 z-20 mx-auto flex w-full max-w-xl flex-wrap items-center justify-between gap-3 rounded-2xl p-3 pl-5"
            >
              <span className="text-body">
                {compared.length === 1
                  ? 'Choisissez au moins une autre simulation.'
                  : `${compared.length} simulations à comparer`}
              </span>
              <span className="flex gap-2">
                <button
                  type="button"
                  className={buttonClass('plain', 'sm')}
                  onClick={() => set('comparer', '')}
                >
                  Effacer
                </button>
                {compared.length > 1 ? (
                  <Link
                    to={`/simulations/comparer?ids=${compared.join(',')}`}
                    className={buttonClass('primary', 'sm')}
                  >
                    <Scale className="size-4" aria-hidden="true" />
                    Comparer
                  </Link>
                ) : null}
              </span>
            </div>
          ) : null}
        </>
      )}
    </div>
  )
}
