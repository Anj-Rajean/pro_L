import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { Alert } from '@/components/ui/States'

import { formatAr, formatNumber } from '../business/labels'
import { aiDurationDetail } from './aiDetails'
import type { AiMaterial, AiMaterialCosts, AiProjectResult, AiPurchaseOrder } from './types'

/** Avertissements et rappel : l'estimation est indicative. */
export function AiNotices({ warnings, notice }: { warnings: string[]; notice: string }) {
  return (
    <div className="flex flex-col gap-2">
      {warnings.map((w) => (
        <Alert key={w} tone="warning">
          {w}
        </Alert>
      ))}
      <p className="text-footnote text-label-2">{notice}</p>
    </div>
  )
}

export function AiMaterialsTable({ materials, caption }: { materials: AiMaterial[]; caption: string }) {
  return (
    <table className="text-body w-full">
      <caption className="text-headline mb-2 text-left font-semibold">{caption}</caption>
      <thead>
        <tr className="text-footnote text-label-2 border-separator border-b text-left">
          <th scope="col" className="py-2 font-medium">
            Matériau
          </th>
          <th scope="col" className="py-2 text-right font-medium">
            Quantité
          </th>
        </tr>
      </thead>
      <tbody>
        {materials.map((m) => (
          <tr key={m.code} className="border-separator border-b last:border-0">
            <td className="py-2">{m.label}</td>
            <td className="py-2 text-right tabular-nums">
              {formatNumber(m.quantity)} {m.unit}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** ml02_v2 : coût des matériaux du gros œuvre, du second œuvre et total. */
export function AiMaterialCostsTable({ costs }: { costs: AiMaterialCosts }) {
  const rows: [string, number, number][] = [
    ['Gros œuvre', costs.structural_m2_mga, costs.structural_mga],
    ['Second œuvre', costs.finishing_m2_mga, costs.finishing_mga],
    ['Total des matériaux', costs.total_m2_mga, costs.total_mga],
  ]
  return (
    <table className="text-body w-full">
      <caption className="text-headline mb-2 text-left font-semibold">Coût des matériaux estimé</caption>
      <thead>
        <tr className="text-footnote text-label-2 border-separator border-b text-left">
          <th scope="col" className="py-2 font-medium">
            Poste
          </th>
          <th scope="col" className="py-2 text-right font-medium">
            Par m²
          </th>
          <th scope="col" className="py-2 text-right font-medium">
            Pour la surface
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, perM2, total]) => (
          <tr key={label} className="border-separator border-b last:border-0">
            <th scope="row" className="py-2 text-left font-normal">
              {label}
            </th>
            <td className="py-2 text-right tabular-nums">{formatAr(perM2)}</td>
            <td className="py-2 text-right tabular-nums">{formatAr(total)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Bon de commande tiré des quantités : barres de fer de 11,8 m, camions de 6 m³, sacs de colle. */
export function AiPurchaseOrderTable({ order }: { order: AiPurchaseOrder }) {
  const rows: [string, string][] = [
    ...order.rebars.map((r): [string, string] => [
      `Fer ${r.diameter} (${r.usage}), ${formatNumber(r.weight_kg)} kg`,
      `${formatNumber(r.bars)} barres de 11,8 m`,
    ]),
    ['Total des barres de fer', `${formatNumber(order.total_bars)} barres`],
    ['Sable', `${formatNumber(order.sand_trucks)} camions de 6 m³`],
    ['Gravier', `${formatNumber(order.gravel_trucks)} camions de 6 m³`],
    ['Colle à carrelage', `${formatNumber(order.tile_glue_bags)} sacs de 25 kg`],
  ]
  return (
    <table className="text-body w-full">
      <caption className="text-headline mb-2 text-left font-semibold">Bon de commande</caption>
      <thead>
        <tr className="text-footnote text-label-2 border-separator border-b text-left">
          <th scope="col" className="py-2 font-medium">
            Article
          </th>
          <th scope="col" className="py-2 text-right font-medium">
            À commander
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} className="border-separator border-b last:border-0">
            <th scope="row" className="py-2 text-left font-normal">
              {label}
            </th>
            <td className="py-2 text-right tabular-nums">{value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

/** Résultat des modèles : coût, durées, ouvriers, quantités, bon de commande, coût des matériaux, saisie traduite. */
export function AiEstimateView({ result }: { result: AiProjectResult }) {
  return (
    <div className="flex flex-col gap-6">
      <MetricGrid label="Résultat de l’estimation">
        <MetricCard
          label="Coût estimé"
          value={formatAr(result.cost_mga)}
          detail={`${formatAr(result.cost_m2_mga)} / m²`}
        />
        <MetricCard
          label="Durée estimée"
          value={`${formatNumber(result.duration_months)} mois`}
          detail={aiDurationDetail(result)}
        />
        {result.labour ? (
          <MetricCard
            label="Effectif moyen"
            value={`${formatNumber(result.labour.workers)} ouvriers`}
            detail={`${formatNumber(result.labour.worker_days)} jours de travail`}
          />
        ) : null}
      </MetricGrid>
      {result.labour ? <p className="text-footnote text-label-2">{result.labour.basis}</p> : null}
      <AiMaterialsTable materials={result.quantities} caption="Quantités de matériaux estimées" />
      <AiPurchaseOrderTable order={result.purchase_order} />
      {result.material_costs ? <AiMaterialCostsTable costs={result.material_costs} /> : null}
      {result.adaptations.length > 0 ? (
        <div>
          <h3 className="text-headline font-semibold">Comment votre saisie a été traduite</h3>
          <ul className="text-body mt-1 list-disc pl-5">
            {result.adaptations.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </div>
      ) : null}
      <AiNotices warnings={result.warnings} notice={result.notice} />
    </div>
  )
}
