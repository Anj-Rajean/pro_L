import { Layers3 } from 'lucide-react'

import type { AiMaterial } from '../ai/types'
import { formatNumber } from '../business/labels'

const mainCodes = new Set([
  'total_ciment_sacs_50kg',
  'total_fer_beton_kg',
  'total_briques_cuites_pcs',
  'total_parpaings_pcs',
  'total_sable_m3',
  'total_gravier_m3',
  'total_moellons_m3',
  'total_bois_charpente_m3',
  'total_toiture_m2',
])

export function MainMaterials({ materials, surface }: { materials: AiMaterial[]; surface: number }) {
  const items = materials.filter((item) => mainCodes.has(item.code) && item.quantity > 0)
  return (
    <section className="border-separator bg-surface rounded-2xl border p-5 shadow-sm sm:p-6">
      <header className="mb-5 flex items-center gap-3">
        <span className="bg-accent-soft text-accent grid size-11 shrink-0 place-items-center rounded-xl">
          <Layers3 className="size-5" aria-hidden="true" />
        </span>
        <div>
          <h2 id="main-materials-title" className="text-headline font-bold">
            Matériaux principaux
          </h2>
          <p className="text-label-2 text-footnote">Gros œuvre et toiture pour {formatNumber(surface)} m²</p>
        </div>
      </header>
      {items.length ? (
        <table aria-labelledby="main-materials-title" className="w-full text-sm">
          <thead className="bg-fill text-label-2 text-left">
            <tr>
              <th scope="col" className="rounded-l-lg px-3 py-3 font-medium">
                Matériau
              </th>
              <th scope="col" className="rounded-r-lg px-3 py-3 text-right font-medium">
                Quantité estimée
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.code} className="border-separator border-b last:border-0">
                <th scope="row" className="px-3 py-4 text-left font-medium">
                  {item.label}
                </th>
                <td className="px-3 py-4 text-right tabular-nums">
                  <strong className="text-accent">{formatNumber(item.quantity)}</strong>{' '}
                  <span className="text-label-2">{item.unit}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-label-2 text-sm">Quantités indisponibles pour ce projet.</p>
      )}
    </section>
  )
}
