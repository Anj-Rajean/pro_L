import { AlertTriangle, CalendarClock, Coins, Users } from 'lucide-react'

import { Badge } from '@/components/ui/Badge'

import { formatAr, formatNumber, MATERIAL_LABELS } from './labels'
import type { Estimate } from './types'

function Metric({
  icon,
  label,
  value,
  detail,
}: {
  icon: React.ReactNode
  label: string
  value: string
  detail?: string
}) {
  return (
    <div className="rounded-card bg-fill/60 flex flex-col gap-1 p-4">
      <dt className="text-footnote text-label-2 flex items-center gap-2">
        {icon}
        {label}
      </dt>
      <dd className="text-title2 font-semibold tabular-nums">{value}</dd>
      {detail ? <dd className="text-footnote text-label-2">{detail}</dd> : null}
    </div>
  )
}

export function EstimateResult({ estimate }: { estimate: Estimate }) {
  const iconClass = 'size-4 text-accent'
  return (
    <section aria-labelledby="estimation-titre" className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="estimation-titre" className="text-title3 font-semibold">
          Estimation
        </h2>
        <Badge tone={estimate.method === 'modele' ? 'accent' : 'neutral'}>
          {estimate.method === 'modele'
            ? `Modèle de prédiction v${estimate.model_version ?? '?'}`
            : 'Calcul par référentiel'}
        </Badge>
      </div>
      <dl className="grid gap-3 sm:grid-cols-3">
        <Metric
          icon={<Coins className={iconClass} aria-hidden="true" />}
          label="Coût estimé"
          value={formatAr(estimate.cost)}
          detail={`${formatAr(estimate.cost_per_m2)} par m²`}
        />
        <Metric
          icon={<CalendarClock className={iconClass} aria-hidden="true" />}
          label="Durée estimée"
          value={`${formatNumber(estimate.duration_months)} mois`}
        />
        <Metric
          icon={<Users className={iconClass} aria-hidden="true" />}
          label="Effectif moyen"
          value={`${estimate.resources.workers} ouvriers`}
          detail={`${formatNumber(estimate.resources.worker_days)} jours de travail`}
        />
      </dl>
      {estimate.warnings.length ? (
        <ul
          className="rounded-control bg-warning-soft text-warning flex flex-col gap-1 px-4 py-3"
          aria-label="Points à vérifier"
        >
          {estimate.warnings.map((w) => (
            <li key={w} className="text-body flex gap-2">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {w}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="overflow-x-auto">
        <table className="text-body w-full">
          <caption className="text-headline mb-2 text-left font-semibold">Matériaux principaux</caption>
          <thead>
            <tr className="text-footnote text-label-2 text-left">
              <th scope="col" className="py-2 font-medium">
                Matériau
              </th>
              <th scope="col" className="py-2 text-right font-medium">
                Quantité
              </th>
            </tr>
          </thead>
          <tbody>
            {estimate.resources.materials.map((m) => (
              <tr key={m.code} className="border-separator border-t">
                <td className="py-2">{MATERIAL_LABELS[m.code] ?? m.code}</td>
                <td className="py-2 text-right tabular-nums">
                  {formatNumber(m.quantity)} {m.unit}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-footnote text-label-2">{estimate.disclaimer}</p>
    </section>
  )
}
