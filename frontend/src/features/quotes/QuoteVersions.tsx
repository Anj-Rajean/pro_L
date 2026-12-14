import { useState } from 'react'
import { Link } from 'react-router'

import { Badge } from '@/components/ui/Badge'
import { SettingsSection } from '@/components/ui/Settings'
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
  const head = 'px-4 py-2 font-medium'
  const cell = 'px-4 py-3 align-top tabular-nums'
  return (
    <SettingsSection
      title="Ce qui change"
      description={`Version ${quote.version} comparée à la version ${previous.version}.`}
    >
      {older.length > 1 ? (
        <div className="border-separator border-b p-3">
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
          <thead>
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
              <th scope="row" className="px-4 py-3 text-left">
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
                <th scope="row" className="px-4 py-3 text-left align-top font-medium">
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
        <p className="text-body text-label-2 border-separator border-t p-4">
          Les prestations sont identiques dans les deux versions.
        </p>
      )}
    </SettingsSection>
  )
}

/** Versions du devis et remarques du client sur chacune. */
export function QuoteHistory({ quote, versions }: { quote: Quote; versions: Quote[] }) {
  return (
    <SettingsSection title="Versions et échanges">
      <ol className="divide-separator divide-y">
        {versions.map((v) => (
          <li key={v.id} className="flex flex-col gap-2 px-4 py-3.5 sm:px-5">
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
    </SettingsSection>
  )
}
