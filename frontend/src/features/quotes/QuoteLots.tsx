import { ChevronDown } from 'lucide-react'

import { formatNumber } from '../business/labels'
import type { Quote } from '../business/types'
import { formatQuoteAr } from './amounts'
import { lotsOf } from './versions'

const num = 'py-2.5 pl-4 text-right whitespace-nowrap tabular-nums'

/** Prestations par lot ; chaque lot se replie. */
export function QuoteLots({ quote }: { quote: Quote }) {
  return (
    <div className="flex flex-col gap-4">
      {lotsOf(quote.lines).map((lot) => (
        <details
          key={lot.name}
          open
          className="group rounded-card border-separator bg-surface shadow-card faq border"
        >
          <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 py-3.5">
            <span className="text-headline flex items-center gap-2 font-semibold">
              <ChevronDown
                className="text-label-3 size-4 -rotate-90 transition-transform duration-200 group-open:rotate-0"
                aria-hidden="true"
              />
              {lot.name}
            </span>
            <span className="font-semibold whitespace-nowrap tabular-nums">{formatQuoteAr(lot.total)}</span>
          </summary>
          <div className="relative overflow-x-auto px-5 pb-4">
            <table className="text-body w-full">
              <caption className="sr-only">Prestations du lot {lot.name}</caption>
              <thead>
                <tr className="text-footnote text-label-2 text-left">
                  <th scope="col" className="py-2 font-medium">
                    Désignation
                  </th>
                  <th scope="col" className="hidden py-2 pl-4 text-right font-medium sm:table-cell">
                    Quantité
                  </th>
                  <th scope="col" className="hidden py-2 pl-4 text-right font-medium sm:table-cell">
                    Prix unitaire
                  </th>
                  <th scope="col" className="py-2 pl-4 text-right font-medium">
                    Montant
                  </th>
                </tr>
              </thead>
              <tbody>
                {lot.lines.map((l) => (
                  <tr key={l.id} className="border-separator border-t">
                    <td className="py-2.5 break-words">
                      {l.designation}
                      {l.description && (
                        <p className="text-footnote text-label-2 whitespace-pre-line">{l.description}</p>
                      )}
                      {!!l.discount_value && (
                        <span className="text-footnote text-label-2 block">
                          Remise de{' '}
                          {l.discount_kind === 'amount'
                            ? formatQuoteAr(l.discount_value)
                            : formatNumber(l.discount_value) + ' %'}
                        </span>
                      )}
                      {/* Sur mobile, quantité et prix passent sous la désignation : le montant reste visible. */}
                      <span className="text-footnote text-label-2 block tabular-nums sm:hidden">
                        {`${formatNumber(l.quantity)} ${l.unit} × ${formatQuoteAr(l.unit_price)}`}
                      </span>
                    </td>
                    <td className={`hidden sm:table-cell ${num}`}>
                      {formatNumber(l.quantity)} {l.unit}
                    </td>
                    <td className={`hidden sm:table-cell ${num}`}>{formatQuoteAr(l.unit_price)}</td>
                    <td className={num}>{formatQuoteAr(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ))}
    </div>
  )
}
