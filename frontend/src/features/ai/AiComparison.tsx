import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { Badge } from '@/components/ui/Badge'
import { Spinner } from '@/components/ui/Spinner'
import { Alert } from '@/components/ui/States'
import { api, ApiError } from '@/lib/api'

import { formatAr, formatNumber } from '../business/labels'
import type { Characteristics, Estimate } from '../business/types'
import { AiMaterialsTable, AiNotices } from './AiResultParts'
import type { AiProjectResult } from './types'

const percent = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0, signDisplay: 'exceptZero' })

const NO_DETAILS: Record<string, string | number> = {}

function gap(ai: number, classic: number): string {
  return classic > 0 ? `${percent.format(((ai - classic) / classic) * 100)} %` : '—'
}

/** Deuxième avis : l'estimation classique et celle des modèles ML01 à ML03, pour la même saisie. */
export function AiComparison({
  characteristics,
  estimate,
  details = NO_DETAILS,
}: {
  characteristics: Characteristics
  estimate: Estimate
  /** Précisions facultatives saisies pour l'IA (mois, hauteur, fondations, pente, accès). */
  details?: Record<string, string | number>
}) {
  const { surface, levels, rooms, construction_type, roof_type, finish_level, region } = characteristics
  const body = { surface, levels, rooms, construction_type, roof_type, finish_level, region, ...details }
  const query = useQuery({
    queryKey: ['ai', 'simulation', body],
    queryFn: () =>
      api<AiProjectResult & { adaptations: string[] }>('/ai/simulation', {
        method: 'POST',
        body,
        auth: false,
      }),
    retry: false,
    staleTime: Infinity,
  })

  return (
    <section aria-labelledby="comparaison-ia" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="comparaison-ia" className="text-title3 font-semibold">
          Comparaison avec l’estimation par IA
        </h2>
        <Badge tone="warning">Expérimental</Badge>
      </div>
      {query.isPending ? (
        <p className="text-body text-label-2 flex items-center gap-2">
          <Spinner /> Calcul par les modèles d’IA…
        </p>
      ) : query.isError ? (
        <Alert tone="warning">
          {query.error instanceof ApiError && query.error.code === 'surface_too_small'
            ? query.error.message
            : 'L’estimation par IA est indisponible pour le moment.'}
        </Alert>
      ) : (
        <AiComparisonBody ai={query.data} estimate={estimate} />
      )}
    </section>
  )
}

function AiComparisonBody({
  ai,
  estimate,
}: {
  ai: AiProjectResult & { adaptations: string[] }
  estimate: Estimate
}) {
  const rows: [string, string, string, string][] = [
    ['Coût total', formatAr(estimate.cost), formatAr(ai.cost_mga), gap(ai.cost_mga, estimate.cost)],
    [
      'Coût au m²',
      formatAr(estimate.cost_per_m2),
      formatAr(ai.cost_m2_mga),
      gap(ai.cost_m2_mga, estimate.cost_per_m2),
    ],
    [
      'Durée',
      `${formatNumber(estimate.duration_months)} mois`,
      `${formatNumber(ai.duration_months)} mois`,
      gap(ai.duration_months, estimate.duration_months),
    ],
  ]
  return (
    <>
      <div className="overflow-x-auto">
        <table className="text-body w-full">
          <caption className="sr-only">Estimation classique et estimation par IA</caption>
          <thead>
            <tr className="text-footnote text-label-2 border-separator border-b text-left">
              <th scope="col" className="py-2 font-medium">
                <span className="sr-only">Indicateur</span>
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Estimation classique
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Estimation par IA
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Écart IA / classique
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, classic, model, diff]) => (
              <tr key={label} className="border-separator border-b last:border-0">
                <th scope="row" className="py-2.5 text-left font-medium">
                  {label}
                </th>
                <td className="py-2.5 text-right tabular-nums">{classic}</td>
                <td className="py-2.5 text-right tabular-nums">{model}</td>
                <td className="text-label-2 py-2.5 text-right tabular-nums">{diff}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-footnote text-label-2">
        Les deux méthodes sont indépendantes : un écart important signale une estimation à faire vérifier par
        un ingénieur.
      </p>
      <details className="text-body">
        <summary className="text-accent cursor-pointer font-semibold">Détail de l’estimation par IA</summary>
        <div className="mt-3 flex flex-col gap-4">
          <AiMaterialsTable materials={ai.materials} caption="Matériaux estimés par l’IA" />
          <div>
            <h3 className="text-headline font-semibold">Comment votre saisie a été traduite</h3>
            <ul className="mt-1 list-disc pl-5">
              {ai.adaptations.map((a) => (
                <li key={a}>{a}</li>
              ))}
              {ai.completed.map((c) => (
                <li key={c.field}>
                  {c.field} : {c.value} (complété : valeur la plus courante)
                </li>
              ))}
            </ul>
          </div>
          <p>
            <Link to="/simulation/ia" className="text-accent font-semibold hover:underline">
              Préciser davantage avec l’estimation par IA complète
            </Link>
          </p>
        </div>
      </details>
      <AiNotices warnings={ai.warnings} notice={ai.notice} />
    </>
  )
}
