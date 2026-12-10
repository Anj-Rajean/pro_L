import { Alert } from '@/components/ui/States'

import { formatNumber } from '../business/labels'
import type { AiMaterial } from './types'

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
