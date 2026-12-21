import { FactList } from '@/components/ui/FactList'
import { SettingsSection } from '@/components/ui/Settings'
import { formatDate } from '@/lib/format'
import { formatNumber } from '../business/labels'
import type { Quote } from '../business/types'
import { TERM_KEYS, TERM_LABELS } from './useQuoteDraft'
import { formatQuoteAr } from './amounts'

export function QuoteFinancialSummary({
  quote,
  initial = false,
  editing = false,
}: {
  quote: Pick<Quote, 'financials' | 'tax_rate' | 'total'>
  initial?: boolean
  editing?: boolean
}) {
  const f = quote.financials
  const taxed = quote.tax_rate != null && Number.isFinite(quote.tax_rate)
  const rows: [string, number][] = []
  if (f) {
    if (f.discount_amount) rows.push(['Sous-total HT', f.subtotal_ht], ['Remise globale', -f.discount_amount])
    if (f.tax_amount || f.discount_amount) rows.push(['Total HT net', f.total_ht])
    if (f.tax_amount) rows.push([`TVA (${formatNumber(quote.tax_rate ?? 0)} %)`, f.tax_amount])
    if (f.deposit_amount)
      rows.push(['Acompte demandé', f.deposit_amount], ['Solde prévu', f.balance_after_deposit])
  }
  return (
    <div className="grid gap-4" aria-label="Détail financier du devis">
      <div>
        <p className="text-footnote text-label-2">
          {initial ? 'Montant de référence' : !f ? 'Montant historique' : taxed ? 'Total TTC' : 'Montant HT'}
        </p>
        <p
          className="mt-1 text-2xl font-semibold tracking-tight wrap-anywhere tabular-nums"
          aria-live="polite"
        >
          {initial ? 'Devis initial · ' : editing ? 'Total : ' : ''}
          {formatQuoteAr(f?.total_ttc ?? quote.total)}
          {initial && ' TTC'}
        </p>
        {!f && <p className="text-footnote text-label-2">Détail fiscal non renseigné</p>}
        {f && !f.tax_amount && (
          <p className="text-footnote text-label-2">
            {taxed ? `TVA (${formatNumber(quote.tax_rate ?? 0)} %)` : 'TVA à renseigner'}
          </p>
        )}
      </div>
      {rows.length > 0 && (
        <dl className="text-body grid gap-2">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-wrap justify-between gap-2">
              <dt className="text-label-2">{label}</dt>
              <dd className="font-medium tabular-nums">{formatQuoteAr(value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {!!f?.deposit_amount && (
        <p className="text-footnote text-label-2">L’acompte demandé ne confirme aucun paiement.</p>
      )}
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
