import { Badge } from '@/components/ui/Badge'

import { formatNumber } from '../../business/labels'
import { DEMO_MATERIALS } from '../data/demo'
import { Bar } from './JourneyPreview'
import { order } from './styles'

export function MaterialsTable() {
  return (
    <table className="text-body w-full">
      <caption className="sr-only">Matériaux du projet d’exemple : quantités prévues et utilisées</caption>
      <thead>
        <tr className="text-footnote text-label-2 text-left">
          <th scope="col" className="pb-3 font-medium">
            Matériau
          </th>
          <th scope="col" className="pb-3 text-right font-medium">
            Prévu
          </th>
          <th scope="col" className="pb-3 text-right font-medium">
            Utilisé
          </th>
          <th scope="col" className="w-2/5 pb-3 pl-8 font-medium max-sm:hidden">
            Consommation
          </th>
        </tr>
      </thead>
      <tbody>
        {DEMO_MATERIALS.map(({ name, unit, planned, used }, i) => (
          <tr key={name} className="a-rise border-separator border-t" style={order(i)}>
            <th scope="row" className="py-3.5 text-left font-medium">
              {name}
              {used > planned ? (
                <Badge tone="danger" className="sm:ml-2">
                  Dépassement
                </Badge>
              ) : null}
            </th>
            <td className="py-3.5 pl-2 text-right tabular-nums">
              {formatNumber(planned)} {unit}
            </td>
            <td className="py-3.5 pl-3 text-right tabular-nums">
              {formatNumber(used)} {unit}
            </td>
            <td aria-hidden="true" className="py-3.5 pl-8 max-sm:hidden">
              <Bar value={(used / planned) * 100} over={used > planned} i={i + 3} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
