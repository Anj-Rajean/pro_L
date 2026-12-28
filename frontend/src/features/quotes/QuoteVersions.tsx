import { useState } from 'react'
import { Link } from 'react-router'

import { Badge } from '@/components/ui/Badge'
import { ToolbarSelect } from '@/components/ui/Toolbar'
import { cn } from '@/lib/cn'
import { formatDateTime } from '@/lib/format'

import { formatNumber, QUOTE_STATUS } from '../business/labels'
import { StatusBadge } from '../business/StatusBadge'
import type { Quote, QuoteLine } from '../business/types'
import { formatQuoteAr } from './amounts'
import { compareQuotes } from './versions'

const KINDS = {
  ajoutee: { label: 'Ajoutée', tone: 'success' },
  supprimee: { label: 'Supprimée', tone: 'danger' },
  modifiee: { label: 'Modifiée', tone: 'warning' },
} as const

const signed = (value: number) =>
  value > 0 ? `+${formatQuoteAr(value)}` : value < 0 ? `−${formatQuoteAr(-value)}` : 'Aucun'

function Line({ line }: { line: QuoteLine | null }) {
  if (!line) return <span className="text-label-3">—</span>
  return (
    <>
      {formatQuoteAr(line.amount)}
      <span className="text-footnote text-label-2 block">
        {formatNumber(line.quantity)} {line.unit} × {formatQuoteAr(line.unit_price)}
      </span>
    </>
  )
}

/** Écarts entre le devis affiché et une version antérieure. */
export function QuoteComparison({ quote, older }: { quote: Quote; older: Quote[] }) {
  const [chosen, setChosen] = useState(older[0]?.id ?? '')
  const previous = older.find((v) => v.id === chosen) ?? older[0]
  if (!previous) return null
  const changes = compareQuotes(previous, quote)
  const head = 'py-2 pr-6 font-normal last:pr-0'
  const cell = 'py-3 pr-6 align-top tabular-nums last:pr-0'
  return (
    <section className="min-w-0">
      <h3 className="text-body font-semibold">Ce qui change</h3>
      <p className="text-footnote text-label-2 mb-3">
        Version {quote.version} comparée à la version {previous.version}.
      </p>
      {older.length > 1 ? (
        <div className="pb-3">
          <ToolbarSelect
            label="Version à comparer"
            value={previous.id}
            onChange={setChosen}
            options={older.map((v) => ({ value: v.id, label: `Version ${v.version}` }))}
          />
        </div>
      ) : null}
      <div
        role="region"
        aria-label="Tableau des différences"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        className="relative overflow-x-auto"
      >
        <table className="text-body w-full min-w-2xl">
          <caption className="sr-only">
            Différences entre les versions {previous.version} et {quote.version}
          </caption>
          <thead className="bg-transparent!">
            <tr className="text-footnote text-label-2 text-left">
              <th scope="col" className={head}>
                Élément
              </th>
              <th scope="col" className={head}>
                Version {previous.version}
              </th>
              <th scope="col" className={head}>
                Version {quote.version}
              </th>
              <th scope="col" className={cn(head, 'text-right')}>
                Écart
              </th>
            </tr>
          </thead>
          <tbody>
            <tr className="border-separator border-t font-semibold">
              <th scope="row" className="py-3 pr-6 text-left">
                Total
              </th>
              <td className={cell}>{formatQuoteAr(previous.total)}</td>
              <td className={cell}>{formatQuoteAr(quote.total)}</td>
              <td className={cn(cell, 'text-right whitespace-nowrap')}>
                {signed(quote.total - previous.total)}
              </td>
            </tr>
            {changes.map((change) => (
              <tr
                key={`${change.kind}-${(change.after ?? change.before)?.id ?? ''}`}
                className="border-separator border-t"
              >
                <th scope="row" className="py-3 pr-6 text-left align-top font-normal">
                  <span className="mr-1 break-words">{change.designation}</span>{' '}
                  <Badge tone={KINDS[change.kind].tone}>{KINDS[change.kind].label}</Badge>
                </th>
                <td className={cell}>
                  <Line line={change.before} />
                </td>
                <td className={cell}>
                  <Line line={change.after} />
                </td>
                <td className={cn(cell, 'text-right whitespace-nowrap')}>{signed(change.gap)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {changes.length ? null : (
        <p className="text-body text-label-2 border-separator border-t py-4">
          Les deux versions ont les mêmes prestations.
        </p>
      )}
    </section>
  )
}

/** Versions du devis et remarques du client sur chacune. */
export function QuoteHistory({ quote, versions }: { quote: Quote; versions: Quote[] }) {
  return (
    <section aria-label="Versions et échanges" className="min-w-0">
      <ol className="divide-separator divide-y">
        {versions.map((v) => (
          <li key={v.id} className="flex flex-col gap-2 py-4 first:pt-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="flex flex-wrap items-center gap-2">
                {v.id === quote.id ? (
                  <span aria-current="page" className="font-semibold">
                    Version {v.version} (affichée)
                  </span>
                ) : (
                  <Link to={`/devis/${v.id}`} className="text-accent font-semibold hover:underline">
                    Version {v.version}
                  </Link>
                )}
                <StatusBadge map={QUOTE_STATUS} status={v.is_expired ? 'expire' : v.status} />
              </span>
              <span className="tabular-nums">{formatQuoteAr(v.total)}</span>
            </div>
            {v.sent_at ? (
              <p className="text-footnote text-label-2">Transmise le {formatDateTime(v.sent_at)}</p>
            ) : null}
            {v.client_comment ? (
              <blockquote className="border-accent/40 text-body border-l-2 pl-3 break-words whitespace-pre-line">
                {v.client_comment}
                <footer className="text-footnote text-label-2">
                  {v.client_name}
                  {v.responded_at ? `, le ${formatDateTime(v.responded_at)}` : ''}
                </footer>
              </blockquote>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  )
}
