import { FactList } from '@/components/ui/FactList'
import { formatDate } from '@/lib/format'
import { formatNumber } from '../business/labels'
import type { Quote } from '../business/types'
import { TERM_KEYS, TERM_LABELS } from './useQuoteDraft'
import { formatQuoteAr } from './amounts'

/** Le total se lit au bas des lignes, dans la même colonne que leurs montants. */
export function QuoteFinancialSummary({
  quote,
  initial = false,
}: {
  quote: Pick<Quote, 'financials' | 'tax_rate' | 'total'>
  initial?: boolean
}) {
  const f = quote.financials
  const taxed = quote.tax_rate != null && Number.isFinite(quote.tax_rate)
  const rows: [string, number][] = []
  if (f) {
    if (f.discount_amount) rows.push(['Sous-total HT', f.subtotal_ht], ['Remise globale', -f.discount_amount])
    if (f.tax_amount || f.discount_amount) rows.push(['Total HT net', f.total_ht])
    if (f.tax_amount) rows.push([`TVA (${formatNumber(quote.tax_rate ?? 0)} %)`, f.tax_amount])
  }
  const note = !f
    ? 'Détail fiscal non renseigné'
    : f.tax_amount
      ? null
      : taxed
        ? `TVA (${formatNumber(quote.tax_rate ?? 0)} %)`
        : 'TVA à renseigner'
  return (
    <div className="border-label border-t pt-5 tabular-nums" aria-label="Détail financier du devis">
      {rows.length > 0 && (
        <dl className="text-body mb-5 grid gap-2">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-x-6">
              <dt className="text-label-2">{label}</dt>
              <dd>{formatQuoteAr(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <p className="text-body">
          {initial ? 'Montant de référence' : !f ? 'Montant historique' : taxed ? 'Total TTC' : 'Montant HT'}
          {note && <span className="text-footnote text-label-2 block">{note}</span>}
        </p>
        <p className="text-title1 ml-auto text-right font-semibold tracking-tight wrap-anywhere">
          {initial ? 'Devis initial · ' : ''}
          {formatQuoteAr(f?.total_ttc ?? quote.total)}
          {initial && ' TTC'}
        </p>
      </div>
      {!!f?.deposit_amount && (
        <p className="text-footnote text-label-2 mt-3 text-right">
          Acompte demandé {formatQuoteAr(f.deposit_amount)}, puis solde de{' '}
          {formatQuoteAr(f.balance_after_deposit)}. L’acompte demandé ne confirme aucun paiement.
        </p>
      )}
    </div>
  )
}

/** Seules les informations renseignées sont affichées. */
function known(facts: [string, string | null | undefined][]): [string, string][] {
  return facts.flatMap(([label, value]) => (value ? [[label, value] as [string, string]] : []))
}

export function QuoteDocumentDetails({ quote }: { quote: Quote }) {
  const d = quote.details
  if (!d) return null
  return (
    <section aria-label="Informations du devis">
      <div className="grid gap-x-10 gap-y-8 md:grid-cols-2 [&_dl]:grid-cols-1!">
        <div>
          <h3 className="text-headline mb-3 font-semibold">Client</h3>
          <FactList
            facts={known([
              ['Nom', d.client_name],
              ['Email', d.client_email],
              ['Téléphone', d.client_phone],
              ['Adresse', d.client_address],
            ])}
          />
        </div>
        <div>
          <h3 className="text-headline mb-3 font-semibold">Ingénieur responsable</h3>
          <FactList
            facts={known([
              ['Nom', d.engineer_name],
              ['Email', d.engineer_email],
              ['Téléphone', d.engineer_phone],
            ])}
          />
        </div>
        <div>
          <h3 className="text-headline mb-3 font-semibold">Chantier</h3>
          <FactList
            facts={known([
              ['Adresse', `${d.site_address}, ${d.site_city}`],
              ['Région', d.site_region],
              ['Début proposé', quote.proposed_start && formatDate(quote.proposed_start)],
              ['Fin estimée', quote.proposed_end && formatDate(quote.proposed_end)],
            ])}
          />
        </div>
        <div>
          <h3 className="text-headline mb-3 font-semibold">Travaux</h3>
          <p className="text-body whitespace-pre-line">{d.description}</p>
          {d.characteristics ? (
            <p className="text-footnote text-label-2 mt-3">
              {formatNumber(d.characteristics.surface)} m² · {d.characteristics.levels} niveau(x) ·{' '}
              {d.characteristics.rooms} pièces
            </p>
          ) : null}
        </div>
      </div>
    </section>
  )
}

export function QuoteTerms({ quote }: { quote: Quote }) {
  const terms = TERM_KEYS.filter((k) => quote.terms?.[k])
  if (!terms.length && !quote.notes) return null
  return (
    <section>
      <h2 className="text-title3 mb-4 font-semibold tracking-tight">Conditions</h2>
      <dl className="text-body grid gap-5">
        {terms.map((k) => (
          <div key={k}>
            <dt className="text-footnote text-label-2 mb-1">{TERM_LABELS[k]}</dt>
            <dd className="whitespace-pre-line">{quote.terms?.[k]}</dd>
          </div>
        ))}
        {quote.notes && (
          <div>
            <dt className="text-footnote text-label-2 mb-1">Observations</dt>
            <dd className="whitespace-pre-line">{quote.notes}</dd>
          </div>
        )}
      </dl>
    </section>
  )
}
