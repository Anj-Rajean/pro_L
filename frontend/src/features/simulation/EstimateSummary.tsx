import { AiNotices } from '../ai/AiResultParts'
import type { AiProjectResult, AiRelational } from '../ai/types'
import { formatAr, formatNumber } from '../business/labels'

function purchases(items: AiRelational['materials']) {
  const groups = new Map<string, (typeof items)[number]>()
  for (const item of items) {
    // Un même matériau peut intervenir à plusieurs étapes, parfois à des prix différents.
    const key = JSON.stringify([item.code, item.unit, item.unit_price_mga])
    const group = groups.get(key)
    if (group) {
      group.quantity += item.quantity
      group.cost_mga += item.cost_mga
    } else groups.set(key, { ...item })
  }
  return [...groups.values()].sort((a, b) => b.cost_mga - a.cost_mga)
}

export function EstimateSummary({ result, surface }: { result: AiProjectResult; surface: number }) {
  const { labour, relational, material_costs: costs } = result
  // Le modèle de prix par étape suppose un mur selon la région. Ne jamais
  // associer son tarif à une quantité issue d'un autre matériau ou modèle.
  const quantities = result.quantities.map((m) => ({
    ...m,
    name: m.label,
    unit_price_mga: null,
    cost_mga: null,
  }))
  const wall = quantities.find(
    (m) => m.code === 'total_parpaings_pcs' || m.code === 'total_briques_cuites_pcs',
  )
  const wallCode = wall?.code === 'total_parpaings_pcs' ? 'MAT_PAR' : 'MAT_BRI'
  const priced = purchases(relational?.materials ?? []).filter(
    (m) => (m.code !== 'MAT_BRI' && m.code !== 'MAT_PAR') || (wall && m.code === wallCode),
  )
  const unpricedWall = wall && !priced.some((m) => m.code === wallCode)
  const materials = priced.length ? (unpricedWall ? [wall, ...priced] : priced) : quantities
  const difference = costs ? costs.total_mga - (costs.structural_mga + costs.finishing_mga) : 0
  const metrics = [
    [
      'Durée totale',
      formatNumber(result.duration_total_days) + ' jours',
      formatNumber(result.duration_months) + ' mois',
    ],
    [
      'Gros œuvre',
      formatNumber(result.duration_structural_days) + ' jours',
      costs && formatAr(costs.structural_mga) + ' de matériaux',
    ],
    [
      'Second œuvre',
      formatNumber(result.duration_finishing_days) + ' jours',
      costs && formatAr(costs.finishing_mga) + ' de matériaux',
    ],
    [
      'Équipe moyenne',
      labour
        ? formatNumber(labour.workers) + (labour.workers === 1 ? ' personne' : ' personnes')
        : 'Non estimée',
      null,
    ],
  ]
  function rows(items: typeof materials) {
    return items.map((m) => (
      <li
        key={JSON.stringify([m.code, m.unit, m.unit_price_mga])}
        className="border-separator flex flex-wrap items-center justify-between gap-2 border-b py-3"
      >
        <div>
          <p className="font-medium">{m.name}</p>
          <p className="text-label-2 text-sm">
            {formatNumber(m.quantity)} {m.unit}
            {m.unit_price_mga !== null && ' × ' + formatAr(m.unit_price_mga)}
          </p>
        </div>
        {m.cost_mga !== null && <strong>{formatAr(m.cost_mga)}</strong>}
      </li>
    ))
  }
  return (
    <section aria-label="Résultat de l’estimation" className="grid min-w-0 gap-5 tabular-nums">
      <header className="estimate-overview rounded-card bg-accent-soft">
        <h2 className="font-medium">Budget estimé pour {formatNumber(surface)} m²</h2>
        <p>{formatAr(result.cost_mga)}</p>
        <span>{formatAr(result.cost_m2_mga)} / m²</span>
      </header>
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {metrics.map(([label, value, detail]) => (
          <div key={label}>
            <dt className="text-label-2 text-sm">{label}</dt>
            <dd className="text-lg font-semibold">{value}</dd>
            {detail && <dd className="text-label-2 text-footnote">{detail}</dd>}
          </div>
        ))}
      </dl>
      <div className="border-separator border-t pt-4">
        <h3 className="flex flex-wrap justify-between gap-1 text-lg font-semibold">
          Budget des matériaux
          {costs && <span>{formatAr(costs.total_mga)}</span>}
        </h3>
        {costs && (
          <p className="text-footnote mt-2">
            {difference === 0
              ? 'Ce montant correspond à la somme des deux phases.'
              : `Ce montant est estimé séparément, soit ${formatAr(Math.abs(difference))} de ${difference > 0 ? 'plus' : 'moins'} que la somme des deux phases.`}{' '}
            Le budget global est calculé au m², matériaux compris. N’y ajoutez pas ces montants.
          </p>
        )}
        <h4 className="mt-4 font-medium">Matériaux principaux</h4>
        <p className="text-label-2 text-footnote">
          {priced.length
            ? 'Le détail des achats est estimé séparément et peut différer du budget matériaux.'
            : 'Prix unitaires indisponibles pour ce projet.'}
        </p>
        {priced.length > 0 && unpricedWall && (
          <p className="text-label-2 text-footnote">Prix unitaire indisponible pour les murs choisis.</p>
        )}
        {materials.length ? <ul>{rows(materials.slice(0, 5))}</ul> : <p>Quantités indisponibles.</p>}
        {materials.length > 5 && (
          <details>
            <summary className="text-accent cursor-pointer py-3 font-medium">
              Autres matériaux ({materials.length - 5})
            </summary>
            <ul>{rows(materials.slice(5))}</ul>
          </details>
        )}
      </div>
      {result.adaptations.length > 0 && (
        <details className="text-label-2 text-sm">
          <summary className="cursor-pointer font-medium">Hypothèses de calcul</summary>
          {result.adaptations.map((note) => (
            <p key={note} className="mt-2">
              {note}
            </p>
          ))}
        </details>
      )}
      <AiNotices
        warnings={[...new Set([...result.warnings, ...(relational?.warnings ?? [])])]}
        notice={result.notice}
      />
    </section>
  )
}
