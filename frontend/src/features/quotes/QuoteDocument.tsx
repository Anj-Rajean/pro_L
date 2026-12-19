import { FactList } from '@/components/ui/FactList'
import { SettingsSection } from '@/components/ui/Settings'
import { formatDate } from '@/lib/format'
import { formatNumber } from '../business/labels'
import type { Quote } from '../business/types'
import { TERM_KEYS, TERM_LABELS } from './useQuoteDraft'
import { formatQuoteAr } from './amounts'

/** Gestalt (proximité) : un seul bloc financier, dans le même ordre que le PDF. */
export function QuoteFinancialSummary({
  quote,
}: {
  quote: Pick<Quote, 'financials' | 'tax_rate' | 'total'>
}) {
  const f = quote.financials
  if (!f)
    return (
      <div>
        <p className="text-footnote text-label-2">Montant historique · détail fiscal non renseigné</p>
        <p className="text-title2 font-semibold">{formatQuoteAr(quote.total)}</p>
      </div>
    )
  const rows = [
    ['Sous-total HT', f.subtotal_ht],
    ['Remise', -f.discount_amount],
    ['Total HT net', f.total_ht],
    [
      quote.tax_rate == null || !Number.isFinite(quote.tax_rate)
        ? 'TVA à renseigner'
        : `TVA (${formatNumber(quote.tax_rate)} %)`,
      f.tax_amount,
    ],
    ['Acompte demandé', f.deposit_amount],
    ['Solde prévu après acompte', f.balance_after_deposit],
  ] as const
  return (
    <div className="flex flex-col gap-3" aria-label="Détail financier du devis">
      <dl className="text-body flex flex-col gap-2">
        {rows.slice(0, 4).map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="text-label-2">{label}</dt>
            <dd className="tabular-nums">{formatQuoteAr(value)}</dd>
          </div>
        ))}
      </dl>
      <div className="border-separator flex flex-wrap items-baseline justify-between gap-3 border-y py-3">
        <span className="text-headline font-semibold">Total TTC</span>
        <strong className="text-title2 tabular-nums">{formatQuoteAr(f.total_ttc)}</strong>
      </div>
      <dl className="text-body flex flex-col gap-2">
        {rows.slice(4).map(([label, value]) => (
          <div key={label} className="flex flex-wrap justify-between gap-2">
            <dt className="text-label-2">{label}</dt>
            <dd className="font-semibold tabular-nums">{formatQuoteAr(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="text-footnote text-label-2">
        L’acompte est demandé au devis ; aucun paiement n’est enregistré ici.
      </p>
    </div>
  )
}

export function QuoteDocumentDetails({ quote }: { quote: Quote }) {
  const d = quote.details
  if (!d) return null
  return (
    <SettingsSection padded title="Informations du devis">
      <div className="grid gap-6 md:grid-cols-2">
        <div>
          <h3 className="text-headline mb-3 font-semibold">Client</h3>
          <FactList
            facts={[
              ['Nom', d.client_name],
              ['Email', d.client_email || 'Non renseigné'],
              ['Téléphone', d.client_phone || 'Non renseigné'],
              ['Adresse', d.client_address || 'Non renseignée'],
            ]}
          />
        </div>
        <div>
          <h3 className="text-headline mb-3 font-semibold">Ingénieur responsable</h3>
          <FactList
            facts={[
              ['Nom', d.engineer_name],
              ['Email', d.engineer_email || 'Non renseigné'],
              ['Téléphone', d.engineer_phone || 'Non renseigné'],
            ]}
          />
        </div>
        <div>
          <h3 className="text-headline mb-3 font-semibold">Chantier et dates proposées</h3>
          <FactList
            facts={[
              ['Adresse', `${d.site_address}, ${d.site_city}`],
              ['Région', d.site_region || 'Non renseignée'],
              ['Début proposé', formatDate(quote.proposed_start ?? null)],
              ['Fin estimée', formatDate(quote.proposed_end ?? null)],
            ]}
          />
        </div>
        <div>
          <h3 className="text-headline mb-3 font-semibold">Objet des travaux</h3>
          <p className="text-body whitespace-pre-line">{d.description}</p>
          {d.characteristics ? (
            <p className="text-footnote text-label-2 mt-3">
              {formatNumber(d.characteristics.surface)} m² · {d.characteristics.levels} niveau(x) ·{' '}
              {d.characteristics.rooms} pièces
            </p>
          ) : null}
        </div>
      </div>
    </SettingsSection>
  )
}

export function QuoteTerms({ quote }: { quote: Quote }) {
  const terms = TERM_KEYS.filter((k) => quote.terms?.[k])
  if (!terms.length && !quote.notes) return null
  return (
    <SettingsSection padded title="Conditions et observations">
      <dl className="grid gap-3">
        {terms.map((k) => (
          <div key={k}>
            <dt className="font-semibold">{TERM_LABELS[k]}</dt>
            <dd className="whitespace-pre-line">{quote.terms?.[k]}</dd>
          </div>
        ))}
        {quote.notes && (
          <div>
            <dt className="font-semibold">Observations</dt>
            <dd className="whitespace-pre-line">{quote.notes}</dd>
          </div>
        )}
      </dl>
    </SettingsSection>
  )
}
