import { QuoteReview } from './QuoteReview'
import { QuoteHistory, QuoteComparison } from './QuoteVersions'
import { useQuotes } from '../business/queries'
import { formatDate } from '@/lib/format'
import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Alert } from '@/components/ui/States'
import type { Quote, QuoteDetails } from '../business/types'
import { netAmount, quoteFinancials } from './amounts'
import { QuoteDocumentDetails, QuoteFinancialSummary, QuoteTerms } from './QuoteDocument'
import { QuoteLots } from './QuoteLots'
import { EditableLots } from './EditableLots'
import { PdfButton } from './PdfButton'
import { useQuoteDraft, orderedLines, TERM_KEYS, TERM_LABELS } from './useQuoteDraft'

const KINDS = [
  { value: 'percent', label: 'Pourcentage (%)' },
  { value: 'amount', label: 'Montant (Ar)' },
]
const DETAIL_FIELDS: { key: keyof Omit<QuoteDetails, 'characteristics'>; label: string }[] = [
  { key: 'client_name', label: 'Nom du client' },
  { key: 'client_email', label: 'Email du client' },
  { key: 'client_phone', label: 'Téléphone du client' },
  { key: 'client_address', label: 'Adresse du client' },
  { key: 'engineer_name', label: 'Nom de l’ingénieur' },
  { key: 'engineer_email', label: 'Email de l’ingénieur' },
  { key: 'engineer_phone', label: 'Téléphone de l’ingénieur' },
  { key: 'site_address', label: 'Adresse du chantier' },
  { key: 'site_city', label: 'Ville du chantier' },
  { key: 'site_region', label: 'Région du chantier' },
]

export function QuoteEditor({
  quote,
  actions,
}: {
  quote: Quote
  actions: (dirty: boolean) => React.ReactNode
}) {
  const { form, values, dirty, isPending, save, error } = useQuoteDraft(quote)
  const { register, formState, handleSubmit } = form
  const [details, setDetails] = useState(false)
  const [tab, setTab] = useState('Prestations')
  const versionsQuery = useQuotes()
  const versions = (versionsQuery.data ?? [quote]).filter((item) => item.request_id === quote.request_id)
  const older = versions.filter((item) => item.version < quote.version)
  const [previewing, setPreviewing] = useState(false)
  const finances = quoteFinancials(values.lines, values)
  const preview: Quote = {
    ...quote,
    ...values,
    financials: finances,
    total: finances.total_ttc,
    proposed_start: values.proposed_start || null,
    proposed_end: values.proposed_end || null,
    lines: orderedLines(values.lines, values.lots).map((l, i) => ({
      ...l,
      id: String(i),
      position: i + 1,
      amount: netAmount(l),
    })),
  }
  const submit = handleSubmit(
    (v) => save(v, true),
    (errors) => {
      setDetails(!!errors.details)
      setTab(errors.lines || errors.details ? 'Prestations' : 'Conditions')
      setPreviewing(false)
    },
  )
  const pending = dirty || isPending
  return (
    <form
      onSubmit={(e) => void submit(e)}
      noValidate
      className="flex min-w-0 flex-col gap-5"
      aria-label="Édition du devis"
    >
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-body mr-auto">
          {values.details?.client_name || quote.client_name} ·{' '}
          {values.details?.engineer_name || quote.engineer_name}
          {values.details?.site_city && ' · ' + values.details.site_city}
          {values.details?.characteristics && ' · ' + String(values.details.characteristics.surface) + ' m²'}
        </p>
        <span role="status" className="text-footnote text-label-2">
          {isPending
            ? 'Enregistrement…'
            : error
              ? 'Échec de l’enregistrement'
              : dirty
                ? 'Modifications non enregistrées'
                : 'Brouillon enregistré'}
        </span>
        <Button variant="secondary" aria-pressed={previewing} onClick={() => setPreviewing(!previewing)}>
          {previewing ? 'Modifier' : 'Aperçu'}
        </Button>
        <PdfButton quote={quote} preview disabled={pending} />
        <PdfButton quote={quote} disabled={pending} />
      </div>
      <p className="text-footnote text-label-2">
        Émis le {formatDate(quote.created_at)} · Validité : {formatDate(values.valid_until)}
      </p>
      <nav aria-label="Rubriques du devis" className="flex flex-wrap gap-2">
        {['Prestations', 'Conditions', 'Documents', 'Historique'].map((label) => (
          <Button
            key={label}
            variant={tab === label ? 'primary' : 'secondary'}
            aria-pressed={tab === label}
            onClick={() => {
              setTab(label)
              setPreviewing(false)
            }}
          >
            {label}
          </Button>
        ))}
      </nav>
      <QuoteReview quote={quote} disabled={pending} />
      {error && <Alert>{error}</Alert>}
      <div className="grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_19rem]">
        <div className="min-w-0">
          <div hidden={previewing}>
            <div className="grid gap-4">
              <div hidden={tab !== 'Prestations'} className="grid gap-4">
                <Button
                  variant="secondary"
                  className="justify-start"
                  aria-expanded={details}
                  onClick={() => setDetails(!details)}
                >
                  Informations
                </Button>
                {details ? (
                  values.details ? (
                    <div className="flex flex-col gap-5">
                      <p className="text-body text-label-2">
                        Informations préremplies du dossier. Les corrections restent propres à cette version
                        du devis.
                      </p>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {DETAIL_FIELDS.map((f) => (
                          <Input
                            key={f.key}
                            label={f.label}
                            error={formState.errors.details?.[f.key]?.message}
                            {...register(`details.${f.key}`)}
                          />
                        ))}
                      </div>
                      <Textarea
                        label="Objet et description des travaux"
                        rows={4}
                        error={formState.errors.details?.description?.message}
                        {...register('details.description')}
                      />
                    </div>
                  ) : (
                    <p className="text-body text-label-2">
                      Les coordonnées de ce devis historique sont consultables dans le dossier d’origine.
                    </p>
                  )
                ) : null}

                <EditableLots quote={quote} form={form} values={values} />
              </div>
              {tab === 'Conditions' ? (
                <div className="flex flex-col gap-6">
                  {/* Gestalt : TVA, remise et acompte sont réunis, avec leur base de calcul explicite. */}
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Input
                      label="TVA (%)"
                      type="number"
                      step="0.01"
                      min={0}
                      max={100}
                      hint="Taux proposé à la création, ajustable pour ce devis."
                      error={formState.errors.tax_rate?.message}
                      {...register('tax_rate', { valueAsNumber: true })}
                    />
                    <Select label="Type de remise" options={KINDS} {...register('discount_kind')} />
                    <Input
                      label={values.discount_kind === 'amount' ? 'Remise (Ar HT)' : 'Remise (%)'}
                      type="number"
                      step="0.01"
                      error={formState.errors.discount_value?.message}
                      {...register('discount_value', { valueAsNumber: true })}
                    />
                    <Select label="Type d’acompte" options={KINDS} {...register('deposit_kind')} />
                    <Input
                      label={
                        values.deposit_kind === 'amount' ? 'Acompte demandé (Ar TTC)' : 'Acompte demandé (%)'
                      }
                      type="number"
                      step="0.01"
                      error={formState.errors.deposit_value?.message}
                      {...register('deposit_value', { valueAsNumber: true })}
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-3">
                    <Input
                      label="Valable jusqu’au"
                      type="date"
                      error={formState.errors.valid_until?.message}
                      {...register('valid_until')}
                    />
                    <Input
                      label="Début proposé"
                      type="date"
                      error={formState.errors.proposed_start?.message}
                      {...register('proposed_start')}
                    />
                    <Input
                      label="Fin estimée"
                      type="date"
                      error={formState.errors.proposed_end?.message}
                      {...register('proposed_end')}
                    />
                  </div>
                  <Textarea
                    label="Conditions et remarques"
                    rows={4}
                    error={formState.errors.notes?.message}
                    {...register('notes')}
                  />

                  <div className="grid gap-3 sm:grid-cols-2">
                    {TERM_KEYS.map((key) => (
                      <Textarea
                        key={key}
                        label={TERM_LABELS[key]}
                        maxLength={2000}
                        {...register(`terms.${key}`)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>
          {tab === 'Documents' && !previewing && (
            <div className="grid gap-3">
              <h3 className="font-semibold">Document du devis enregistré</h3>
              <p>Le PDF reprend les prestations, les montants et les conditions de la dernière sauvegarde.</p>
              <PdfButton quote={quote} preview disabled={pending} />
              <PdfButton quote={quote} disabled={pending} />
            </div>
          )}
          {tab === 'Historique' && !previewing && (
            <div className="grid gap-4">
              {versionsQuery.isError ? (
                <Alert>Impossible de charger les versions du devis.</Alert>
              ) : (
                <QuoteHistory quote={quote} versions={versions} />
              )}
              {older.length > 0 && <QuoteComparison quote={quote} older={older} />}
            </div>
          )}
          {previewing && (
            <>
              <QuoteDocumentDetails quote={preview} />
              <QuoteLots quote={preview} />
              <QuoteTerms quote={preview} />
              {pending && <p>Enregistrez le brouillon pour consulter le PDF de cette version.</p>}
            </>
          )}
        </div>
        <aside className="xl:sticky xl:top-24">
          <QuoteFinancialSummary quote={preview} editing />
          <p className="text-footnote mt-3">{values.lines.length} prestation(s)</p>
        </aside>
      </div>
      <div className="border-separator bg-surface sticky bottom-3 z-10 flex flex-wrap justify-end rounded-xl border p-4 shadow-lg">
        <div className="flex flex-wrap gap-3">
          <Button type="submit" loading={isPending} disabled={!dirty || isPending}>
            Enregistrer le brouillon
          </Button>
          {actions(pending)}
        </div>
      </div>
      {pending ? (
        <p className="text-footnote text-label-2">
          Enregistrez le brouillon avant de le transmettre au client.
        </p>
      ) : null}
    </form>
  )
}
