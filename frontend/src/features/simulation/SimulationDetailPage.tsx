import { Printer } from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { GridBackground } from '@/components/layout/GridBackground'
import { Breadcrumb } from '@/components/ui/Breadcrumb'
import { Button, buttonClass } from '@/components/ui/Button'
import { FactList } from '@/components/ui/FactList'
import { Card, PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { paramTabs } from '@/components/ui/paramTabs'
import { TabNav } from '@/components/ui/TabNav'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime } from '@/lib/format'
import { HouseIllustration, specOf } from '@/components/house-illustration'

import {
  constructionLabel,
  finishLabel,
  formatAr,
  formatNumber,
  levelsLabel,
  MATERIAL_LABELS,
  roofLabel,
} from '../business/labels'
import { useSimulation } from '../business/queries'
import { simulationName } from './compare'
import { SimulationActions } from './SimulationActions'

const TABS = [
  { key: 'resume', label: 'Vue d’ensemble' },
  { key: 'maison', label: 'Caractéristiques' },
  { key: 'budget', label: 'Budget' },
  { key: 'duree', label: 'Durée' },
  { key: 'materiaux', label: 'Matériaux' },
] as const

export function SimulationDetailPage() {
  const { id = '' } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { can } = useAuth()
  const query = useSimulation(id)
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const sim = query.data
  const { estimate } = sim
  const { active, items } = paramTabs(params, 'onglet', TABS)
  const method =
    estimate.method === 'modele'
      ? `Modèle de prédiction, version ${estimate.model_version ?? 'inconnue'}`
      : 'Référentiel de coûts de la plateforme'

  const panels: Record<(typeof TABS)[number]['key'], ReactNode> = {
    resume: (
      <div className="grid gap-6 md:grid-cols-2">
        <HouseIllustration {...specOf(sim)} className="bg-surface-2 h-64 w-full rounded-xl" />
        <div className="flex flex-col gap-5">
          <div>
            <p className="text-footnote text-label-2">Budget estimé</p>
            <p className="text-title1 font-semibold tabular-nums">{formatAr(estimate.cost)}</p>
            <p className="text-footnote text-label-2">
              {estimate.method === 'modele'
                ? `Régression ridge · version ${estimate.model_version ?? 'inconnue'}`
                : 'Calcul par règles · référentiel de coûts'}
            </p>
          </div>
          <div>
            <p className="text-footnote text-label-2">Durée estimée</p>
            <p className="text-title2 font-semibold">{formatNumber(estimate.duration_months)} mois</p>
          </div>
          <p className="text-body text-label-2">
            {formatNumber(sim.surface)} m² · {levelsLabel(sim.levels)} · {sim.rooms} pièces · finition{' '}
            {finishLabel(sim.finish_level).toLowerCase()}
          </p>
          {sim.demands.length ? (
            <p className="text-body">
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
        </div>
      </div>
    ),
    maison: (
      <FactList
        facts={[
          ['Surface habitable', `${formatNumber(sim.surface)} m²`],
          ['Niveaux', levelsLabel(sim.levels)],
          ['Pièces', String(sim.rooms)],
          ['Structure', constructionLabel(sim.construction_type)],
          ['Toiture', roofLabel(sim.roof_type)],
          ['Finition', finishLabel(sim.finish_level)],
          ['Région', sim.region ?? 'Non précisée'],
        ]}
      />
    ),
    budget: (
      <FactList
        facts={[
          ['Budget estimé', formatAr(estimate.cost)],
          ['Coût par m²', formatAr(estimate.cost_per_m2)],
          ['Méthode', method],
          ['Estimation du', formatDateTime(sim.estimated_at)],
        ]}
      />
    ),
    duree: (
      <FactList
        facts={[
          ['Durée estimée', `${formatNumber(estimate.duration_months)} mois`],
          ['Effectif moyen', `${estimate.resources.workers} personnes`],
          ['Travail total', `${formatNumber(estimate.resources.worker_days)} jours de travail`],
        ]}
      />
    ),
    materiaux: estimate.resources.materials.length ? (
      <table className="text-body w-full">
        <caption className="sr-only">Quantités estimées</caption>
        <thead>
          <tr className="text-footnote text-label-2 text-left">
            <th scope="col" className="py-2 font-medium">
              Matériau
            </th>
            <th scope="col" className="py-2 text-right font-medium">
              Quantité estimée
            </th>
          </tr>
        </thead>
        <tbody>
          {estimate.resources.materials.map((m) => (
            <tr key={m.code} className="border-separator border-t">
              <td className="py-2.5">{MATERIAL_LABELS[m.code] ?? m.code}</td>
              <td className="py-2.5 text-right tabular-nums">
                {formatNumber(m.quantity)} {m.unit}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    ) : (
      <p className="text-body text-label-2">Quantités indisponibles pour cette simulation.</p>
    ),
  }

  return (
    <div className="flex flex-col gap-6">
      <GridBackground />
      <Breadcrumb
        items={[
          { label: 'Mon espace', to: '/espace' },
          { label: 'Mes simulations', to: '/simulations' },
          { label: simulationName(sim) },
        ]}
      />
      <PageHeader
        title={simulationName(sim)}
        description={`Simulation du ${formatDate(sim.created_at)}`}
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <Button
              variant="secondary"
              icon={<Printer className="size-4" aria-hidden="true" />}
              onClick={() => window.print()}
            >
              Résumé (PDF)
            </Button>
            {can('demands.create') ? (
              <Link to={`/demandes/nouvelle?simulation=${sim.id}`} className={buttonClass()}>
                Créer une demande
              </Link>
            ) : null}
            <SimulationActions sim={sim} onDeleted={() => void navigate('/simulations', { replace: true })} />
          </div>
        }
      />
      <TabNav label="Détail de la simulation" items={items} />
      {/* À l'impression, tous les onglets se suivent : le résumé est complet. */}
      {TABS.map((tab) => (
        <Card key={tab.key} className={tab.key === active ? undefined : 'hidden print:block'}>
          <h2
            className={tab.key === active ? 'sr-only print:not-sr-only' : 'text-headline mb-3 font-semibold'}
          >
            {tab.label}
          </h2>
          {panels[tab.key]}
        </Card>
      ))}
      <p className="text-footnote text-label-2">
        Le calcul enregistré utilise la surface, les niveaux, les pièces, la structure, la toiture et la
        finition. La région reste informative. Les ratios du référentiel servent à estimer l’effectif et les
        quantités de matériaux.
      </p>
      {estimate.warnings.length ? (
        <Alert tone="warning" title="Points à vérifier">
          <ul className="list-disc pl-5">
            {estimate.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      <p className="text-footnote text-label-2">{estimate.disclaimer}</p>
    </div>
  )
}
