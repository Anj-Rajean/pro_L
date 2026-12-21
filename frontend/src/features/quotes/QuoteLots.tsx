import { formatNumber } from '../business/labels'
import type { Quote } from '../business/types'
import { formatQuoteAr } from './amounts'
import { lotsOf, OTHER_LOT } from './versions'

export function QuoteLots({ quote }: { quote: Quote }) {
  const lots = lotsOf(quote.lines)
  if (!lots.length) return <p className="text-label-2 py-6">Aucune prestation dans ce devis.</p>
  return (
    <div className="border-separator bg-surface overflow-x-auto rounded-2xl border">
      <table className="text-body w-full text-left tabular-nums">
        <caption className="sr-only">Prestations du devis par lot</caption>
        <thead className="text-footnote text-label-2">
          <tr className="[&>th]:px-3 [&>th]:py-4 [&>th]:font-medium sm:[&>th]:px-5">
            <th scope="col">Désignation</th>
            <th scope="col" className="hidden text-right sm:table-cell">
              Quantité
            </th>
            <th scope="col" className="hidden text-right sm:table-cell">
              Prix unitaire HT
            </th>
            <th scope="col" className="text-right">
              Montant HT
            </th>
          </tr>
        </thead>
        {lots.map((lot) => (
          <tbody key={lot.name} className="border-separator border-t">
            {(lots.length > 1 || lot.name !== OTHER_LOT) && (
              <tr className="bg-surface-2">
                <th scope="rowgroup" colSpan={4} className="px-3 py-3 font-semibold sm:px-5">
                  <div className="flex flex-wrap justify-between gap-2">
                    <span className="wrap-anywhere">{lot.name}</span>
                    {lots.length > 1 && <span>{formatQuoteAr(lot.total)}</span>}
                  </div>
                </th>
              </tr>
            )}
            {lot.lines.map((line) => (
              <tr
                key={line.id}
                className="border-separator border-b last:border-0 [&>td]:px-3 [&>td]:py-4 sm:[&>td]:px-5"
              >
                <td className="wrap-anywhere">
                  <span className="font-medium">{line.designation}</span>
                  {line.description && line.description !== line.designation && (
                    <p className="text-footnote text-label-2 mt-1 whitespace-pre-line">{line.description}</p>
                  )}
                  <span className="text-footnote text-label-2 mt-1 block sm:hidden">
                    {formatNumber(line.quantity)} {line.unit} × {formatQuoteAr(line.unit_price)}
                  </span>
                  {!!line.discount_value && (
                    <span className="text-footnote text-accent block">
                      Remise de{' '}
                      {line.discount_kind === 'amount'
                        ? formatQuoteAr(line.discount_value)
                        : formatNumber(line.discount_value) + ' %'}
                    </span>
                  )}
                </td>
                <td className="hidden text-right sm:table-cell">
                  {formatNumber(line.quantity)} {line.unit}
                </td>
                <td className="hidden text-right whitespace-nowrap sm:table-cell">
                  {formatQuoteAr(line.unit_price)}
                </td>
                <td className="text-right font-semibold whitespace-nowrap">{formatQuoteAr(line.amount)}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}
