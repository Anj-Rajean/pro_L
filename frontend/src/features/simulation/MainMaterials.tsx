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
    <section>
      <header className="mb-5">
        <h2 id="main-materials-title" className="text-headline font-bold">
          Matériaux principaux
        </h2>
        <p className="text-label-2 text-footnote">Gros œuvre et toiture pour {formatNumber(surface)} m²</p>
      </header>
      {items.length ? (
        <table aria-labelledby="main-materials-title" className="w-full text-sm">
          <thead className="text-label-2 text-left">
            <tr>
              <th scope="col" className="py-3 pr-3 font-medium">
                Matériau
              </th>
              <th scope="col" className="py-3 pr-3 text-right font-medium">
                Quantité estimée
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.code} className="border-separator border-b last:border-0">
                <th scope="row" className="py-4 pr-3 text-left font-medium">
                  {item.label}
                </th>
                <td className="py-4 pr-3 text-right tabular-nums">
                  <strong>{formatNumber(item.quantity)}</strong>{' '}
                  <span className="text-label-2">{item.unit}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-label-2 text-sm">Nous n’avons pas les quantités pour ce projet.</p>
      )}
    </section>
  )
}
