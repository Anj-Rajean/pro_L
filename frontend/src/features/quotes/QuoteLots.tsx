import { cn } from '@/lib/cn'

import { formatNumber } from '../business/labels'
import type { Quote } from '../business/types'
import { formatQuoteAr } from './amounts'
import { lotsOf, OTHER_LOT } from './versions'

export function QuoteLots({ quote }: { quote: Quote }) {
  const lots = lotsOf(quote.lines)
  if (!lots.length) return <p className="text-label-2 py-6">Aucune prestation dans ce devis.</p>
  return (
    <table className="w-full text-left tabular-nums">
      <caption className="sr-only">Prestations du devis par lot</caption>
      <thead className="text-footnote text-label-2 bg-transparent!">
        <tr>
          <th scope="col" className="pb-2 font-normal">
            <span className="sr-only">Désignation</span>
          </th>
          <th scope="col" className="pb-2 text-right font-normal">
            Montant HT
          </th>
        </tr>
      </thead>
      {lots.map((lot, index) => (
        <tbody key={lot.name}>
          {(lots.length > 1 || lot.name !== OTHER_LOT) && (
            <tr className="align-baseline">
              <th
                scope="rowgroup"
                colSpan={lots.length > 1 && lot.lines.length > 1 ? 1 : 2}
                className={cn(
                  'text-title3 pb-3 font-semibold tracking-tight wrap-anywhere',
                  index ? 'pt-10' : 'pt-2',
                )}
              >
                {lot.name}
              </th>
              {lots.length > 1 && lot.lines.length > 1 && (
                <td
                  className={cn(
                    'text-body text-label-2 pb-3 pl-6 text-right whitespace-nowrap',
                    index ? 'pt-10' : 'pt-2',
                  )}
                >
                  {formatQuoteAr(lot.total)}
                </td>
              )}
            </tr>
          )}
          {lot.lines.map((line) => (
            <tr key={line.id} className="border-separator border-t align-baseline">
              <td className="py-4 wrap-anywhere">
                <span className="text-body">{line.designation}</span>
                {line.description && line.description !== line.designation && (
                  <p className="text-footnote text-label-2 mt-1 whitespace-pre-line">{line.description}</p>
                )}
                <span className="text-footnote text-label-2 mt-1 block">
                  {formatNumber(line.quantity)} {line.unit} × {formatQuoteAr(line.unit_price)}
                  {!!line.discount_value &&
                    ` · remise de ${
                      line.discount_kind === 'amount'
                        ? formatQuoteAr(line.discount_value)
                        : formatNumber(line.discount_value) + ' %'
                    }`}
                </span>
              </td>
              <td className="text-body py-4 pl-6 text-right whitespace-nowrap">
                {formatQuoteAr(line.amount)}
              </td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  )
}
