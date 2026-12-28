import { Checkbox } from '@/components/ui/Checkbox'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { Alert } from '@/components/ui/States'

import { formatAr, formatNumber } from '../business/labels'
import { aiDurationDetail } from './aiDetails'
import type {
  AiMaterial,
  AiMaterialCosts,
  AiProjectResult,
  AiPurchaseOrder,
  AiRelational,
  AiTaskCost,
} from './types'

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

/** Coût indicatif d'une tâche ; les matériaux sans prix connu sont nommés. */
export function AiTaskCostTable({ cost }: { cost: AiTaskCost }) {
  const rows: [string, number][] = [
    ['Main-d’œuvre', cost.labour_mga],
    ...cost.lines.map((l): [string, number] => [
      `${l.label} · ${formatNumber(l.quantity)} ${l.unit}`,
      l.cost_mga,
    ]),
  ]
  return (
    <div>
      <table className="text-body w-full">
        <caption className="text-headline mb-2 text-left font-semibold">Coût indicatif</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Poste</th>
            <th scope="col">Montant</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, amount]) => (
            <tr key={label} className="border-separator border-b">
              <th scope="row" className="py-2 text-left font-normal">
                {label}
              </th>
              <td className="py-2 text-right tabular-nums">{formatAr(amount)}</td>
            </tr>
          ))}
          <tr>
            <th scope="row" className="py-2 text-left font-semibold">
              {cost.unpriced.length ? 'Total partiel' : 'Total'}
            </th>
            <td className="py-2 text-right font-semibold tabular-nums">{formatAr(cost.total_mga)}</td>
          </tr>
        </tbody>
      </table>
      {cost.unpriced.length ? (
        <p className="text-footnote mt-1">Sans prix, donc non compté : {cost.unpriced.join(', ')}.</p>
      ) : null}
      <p className="text-footnote text-label-2 mt-1">{cost.basis}</p>
    </div>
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

const TH = 'py-2 font-medium'
const ROW = 'border-separator border-b last:border-0'

/** Modèle relationnel : coûts par poste, avec le total propre à ce modèle. */
export function AiCostItemsTable({ relational }: { relational: AiRelational }) {
  return (
    <div>
      <table className="text-body w-full">
        <caption className="text-headline mb-2 text-left font-semibold">Coûts par poste</caption>
        <thead>
          <tr className="text-footnote text-label-2 border-separator border-b text-left">
            <th scope="col" className={TH}>
              Poste
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Montant
            </th>
          </tr>
        </thead>
        <tbody>
          {relational.costs.map((c) => (
            <tr key={c.code} className={ROW}>
              <th scope="row" className="py-2 text-left font-normal">
                {c.label}
              </th>
              <td className="py-2 text-right tabular-nums">{formatAr(c.amount_mga)}</td>
            </tr>
          ))}
          <tr className={ROW}>
            <th scope="row" className="py-2 text-left font-semibold">
              Total ({formatAr(relational.cost_m2_mga)} / m²)
            </th>
            <td className="py-2 text-right font-semibold tabular-nums">{formatAr(relational.total_mga)}</td>
          </tr>
        </tbody>
      </table>
      <p className="text-footnote text-label-2 mt-1">
        Ce détail vient d’un second calcul. Son total peut différer du coût affiché plus haut.
      </p>
    </div>
  )
}

/** Modèle relationnel : durée des 14 étapes, puis durée calendaire des travaux (étapes en partie simultanées). */
export function AiStagesTable({ relational }: { relational: AiRelational }) {
  return (
    <div>
      <table className="text-body w-full">
        <caption className="text-headline mb-2 text-left font-semibold">Planning par étape</caption>
        <thead>
          <tr className="text-footnote text-label-2 border-separator border-b text-left">
            <th scope="col" className={TH}>
              Étape
            </th>
            <th scope="col" className={`${TH} text-right`}>
              Durée
            </th>
          </tr>
        </thead>
        <tbody>
          {relational.stages.map((s) => (
            <tr key={s.code} className={ROW}>
              <th scope="row" className="py-2 text-left font-normal">
                {s.code} · {s.label}
              </th>
              <td className="py-2 text-right tabular-nums">
                {s.days === 0 ? 'Aucune' : `${formatNumber(s.days)} j`}
              </td>
            </tr>
          ))}
          <tr className={ROW}>
            <th scope="row" className="py-2 text-left font-semibold">
              Durée calendaire des travaux (E02 à E14)
            </th>
            <td className="py-2 text-right font-semibold tabular-nums">
              {formatNumber(relational.calendar_days)} j ({formatNumber(relational.calendar_months)} mois)
            </td>
          </tr>
        </tbody>
      </table>
      <p className="text-footnote text-label-2 mt-1">
        Les étapes se chevauchent sur le chantier : les {formatNumber(relational.works_days)} jours de travaux
        tiennent en {formatNumber(relational.calendar_days)} jours calendaires, après{' '}
        {formatNumber(relational.admin_days)} jours d’études et de permis (E01).
      </p>
    </div>
  )
}

/** Modèle relationnel : matériaux de chaque étape avec le prix unitaire de la région. */
export function AiStageMaterialsTable({ relational }: { relational: AiRelational }) {
  return (
    <details className="border-separator border-t pt-5">
      <summary className="text-headline cursor-pointer font-semibold">
        Matériaux par étape · {formatAr(relational.materials_cost_mga)}
      </summary>
      <div className="mt-3 overflow-x-auto">
        <table className="text-body w-full min-w-[36rem]">
          <caption className="sr-only">Matériaux par étape, prix unitaires de la région</caption>
          <thead>
            <tr className="text-footnote text-label-2 border-separator border-b text-left">
              <th scope="col" className={TH}>
                Étape
              </th>
              <th scope="col" className={TH}>
                Matériau
              </th>
              <th scope="col" className={`${TH} text-right`}>
                Quantité
              </th>
              <th scope="col" className={`${TH} text-right`}>
                Prix unitaire
              </th>
              <th scope="col" className={`${TH} text-right`}>
                Coût
              </th>
            </tr>
          </thead>
          <tbody>
            {relational.materials.map((m) => (
              <tr key={`${m.stage_code}-${m.code}`} className={ROW}>
                <td className="py-2" title={m.stage_label}>
                  {m.stage_code}
                </td>
                <td className="py-2">{m.name}</td>
                <td className="py-2 text-right tabular-nums">
                  {formatNumber(m.quantity)} {m.unit}
                </td>
                <td className="py-2 text-right tabular-nums">{formatAr(m.unit_price_mga)}</td>
                <td className="py-2 text-right tabular-nums">{formatAr(m.cost_mga)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

/** Résultat des modèles : coût, durées, ouvriers, quantités, bon de commande, coût des matériaux, saisie traduite. */
function ResultPanel({ children }: { children: ReactNode }) {
  return <section className="border-label min-w-0 overflow-x-auto border-t pt-5">{children}</section>
}

export function AiEstimateView({ result }: { result: AiProjectResult }) {
  return (
    <div className="flex flex-col gap-5">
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
      <p className="text-footnote text-label-2 px-1">
        Estimés : coût, durées et quantités. Calculés à partir de ces estimations :{' '}
        {result.labour ? 'effectif et bon de commande' : 'bon de commande'}.
      </p>
      {result.labour ? <p className="text-footnote text-label-2 px-1">{result.labour.basis}</p> : null}
      <div className="grid items-start gap-5 lg:grid-cols-2">
        <ResultPanel>
          <AiMaterialsTable materials={result.quantities} caption="Quantités de matériaux estimées" />
        </ResultPanel>
        <ResultPanel>
          <AiPurchaseOrderTable order={result.purchase_order} />
        </ResultPanel>
      </div>
      {result.material_costs ? (
        <ResultPanel>
          <AiMaterialCostsTable costs={result.material_costs} />
        </ResultPanel>
      ) : null}
      {result.relational ? (
        <>
          <div className="grid items-start gap-5 lg:grid-cols-2">
            <ResultPanel>
              <AiCostItemsTable relational={result.relational} />
            </ResultPanel>
            <ResultPanel>
              <AiStagesTable relational={result.relational} />
            </ResultPanel>
          </div>
          <ResultPanel>
            <AiStageMaterialsTable relational={result.relational} />
          </ResultPanel>
        </>
      ) : null}
      {result.adaptations.length > 0 ? (
        <ResultPanel>
          <h3 className="text-headline font-semibold">Comment vos réponses ont été lues</h3>
          <ul className="text-body mt-1 list-disc pl-5">
            {result.adaptations.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </ResultPanel>
      ) : null}
      <AiNotices
        warnings={[...result.warnings, ...(result.relational?.warnings ?? [])]}
        notice={result.notice}
      />
    </div>
  )
}

export function CompareV03({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <Checkbox
      label="Comparer avec V03 (expérimental)"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
    />
  )
}

export function V03Comparison({ result }: { result: AiProjectResult }) {
  const comparison = result.v03
  if (!comparison) return null
  return (
    <section className="border-label mb-5 flex flex-col gap-3 border-t pt-5">
      <h3 className="text-headline font-semibold">Comparaison expérimentale V03</h3>
      <p>
        Référence : {formatAr(result.cost_mga)} · {formatNumber(result.duration_months)} mois
      </p>
      <p className="font-semibold">
        V03 : {formatAr(comparison.cost_mga)} · {formatNumber(comparison.duration_months)} mois
      </p>
      <p className="text-footnote">Seule la référence sert au chiffrage et au bon de commande.</p>
      <details>
        <summary className="min-h-11 cursor-pointer py-3">Voir les quantités V03</summary>
        <AiMaterialsTable caption="Matériaux estimés par V03" materials={comparison.quantities} />
      </details>
      <AiNotices warnings={comparison.warnings} notice={comparison.notice} />
    </section>
  )
}
import type { ReactNode } from 'react'
