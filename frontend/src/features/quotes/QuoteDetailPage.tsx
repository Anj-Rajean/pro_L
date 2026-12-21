import { quoteStatus } from './versions'
import { useState } from 'react'
import { Link, useNavigate, useParams, useLocation } from 'react-router'

import { ChevronLeft, ArrowUpRight } from 'lucide-react'
import { Button, buttonClass } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { FactList } from '@/components/ui/FactList'
import { Textarea } from '@/components/ui/Input'
import { Card, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { HouseIllustration, specOf } from '@/components/house-illustration'

import { QUOTE_STATUS } from '../business/labels'
import { keys, useApiMutation, useDemand, useQuote, useQuotes } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import type { Quote } from '../business/types'
import { formatQuoteAr } from './amounts'
import { PdfButton } from './PdfButton'
import { QuoteEditor } from './QuoteEditor'
import { QuoteAmendments, OfferControls } from './OfferControls'
import { QuoteDocumentDetails, QuoteFinancialSummary, QuoteTerms } from './QuoteDocument'
import { QuoteLots } from './QuoteLots'
import { QuoteComparison, QuoteHistory } from './QuoteVersions'

type Decision = 'accepter' | 'refuser' | 'reviser'

function RespondDialogs({
  quote,
  decision,
  onClose,
}: {
  quote: Quote
  decision: Decision | null
  onClose: () => void
}) {
  const { notify } = useToast()
  const navigate = useNavigate()
  const [comment, setComment] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const respond = useApiMutation<Quote, { decision: Decision; comment: string | null }>(
    (body) => ({ path: `/quotes/${quote.id}/respond`, method: 'POST', body }),
    {
      setData: (q) => keys.quote(q.id),
      invalidate: [keys.quoteLists, keys.demand(quote.request_id), keys.projectsAll, keys.demandLists],
    },
  )
  // Un nouvel essai repart d'une confirmation vierge.
  const close = () => {
    setAgreed(false)
    setError(null)
    onClose()
  }
  const submit = async (d: Decision) => {
    if (d === 'reviser' && !comment.trim()) {
      setError('Précisez les modifications souhaitées.')
      return
    }
    try {
      const result = await respond.mutateAsync({ decision: d, comment: comment.trim() || null })
      close()
      if (d === 'accepter' && result.project_id) {
        notify('Devis accepté : votre projet de construction est créé.')
        void navigate(`/projets/${result.project_id}`)
      } else {
        notify(d === 'refuser' ? 'Devis refusé.' : 'Demande de révision envoyée à l’ingénieur.')
      }
    } catch (e) {
      setError(errorMessage(e))
    }
  }
  return (
    <>
      <ConfirmDialog
        open={decision === 'accepter'}
        title="Accepter ce devis ?"
        description="L’acceptation est définitive : les autres versions ne pourront plus être acceptées et le projet de construction est créé."
        confirmLabel="Accepter le devis"
        confirmDisabled={!agreed || respond.isPending}
        onClose={close}
        onConfirm={() => submit('accepter')}
      >
        <div className="flex flex-col gap-4">
          {error ? <Alert>{error}</Alert> : null}
          <FactList
            facts={[
              ['Devis', quote.reference],
              ['Version', String(quote.version)],
              ['Valable jusqu’au', formatDate(quote.valid_until)],
            ]}
          />
          <QuoteTerms quote={quote} />
          <QuoteFinancialSummary quote={quote} />
          <Textarea
            label="Remarques à l’ingénieur (facultatif)"
            rows={3}
            maxLength={1000}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <Checkbox
            label="J’ai lu ce devis et j’accepte son montant et ses conditions."
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
        </div>
      </ConfirmDialog>
      <Dialog
        open={decision === 'refuser' || decision === 'reviser'}
        onClose={close}
        title={decision === 'reviser' ? 'Demander une révision' : 'Refuser le devis'}
        description={
          decision === 'reviser'
            ? 'L’ingénieur préparera une nouvelle version tenant compte de vos remarques.'
            : 'Vous pouvez expliquer votre décision à l’ingénieur.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={close}>
              Retour
            </Button>
            <Button
              variant={decision === 'refuser' ? 'destructive' : 'primary'}
              loading={respond.isPending}
              onClick={() => void submit(decision ?? 'refuser')}
            >
              {decision === 'reviser' ? 'Envoyer la demande' : 'Refuser'}
            </Button>
          </>
        }
      >
        {decision === 'reviser' ? (
          <p className="text-footnote text-label-2 mb-3">
            Par exemple : finitions, quantités, prestations à ajouter ou à retirer, explications souhaitées.
          </p>
        ) : null}
        <Textarea
          label={decision === 'reviser' ? 'Modifications souhaitées' : 'Commentaire (facultatif)'}
          required={decision === 'reviser'}
          rows={4}
          maxLength={1000}
          value={comment}
          error={error ?? undefined}
          onChange={(e) => setComment(e.target.value)}
        />
      </Dialog>
    </>
  )
}

export function QuoteDetailPage() {
  const { id = '' } = useParams()
  const location = useLocation()
  const candidate: unknown = (location.state as { returnTo?: unknown } | null)?.returnTo
  const returnTo = typeof candidate === 'string' && /^\/devis(?:\?|$)/.test(candidate) ? candidate : '/devis'
  const [tab, setTab] = useState('Prestations')
  const query = useQuote(id)
  const list = useQuotes()
  const navigate = useNavigate()
  const { notify } = useToast()
  const [decision, setDecision] = useState<Decision | null>(null)
  const [confirmSend, setConfirmSend] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const send = useApiMutation<Quote>(() => ({ path: `/quotes/${id}/send`, method: 'POST' }), {
    setData: (q) => keys.quote(q.id),
    invalidate: [keys.quoteLists, keys.demandLists],
  })
  const remove = useApiMutation<undefined>(() => ({ path: `/quotes/${id}`, method: 'DELETE' }), {
    invalidate: [keys.quotesAll, keys.demandsAll],
  })
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const quote = query.data
  const versions = (list.data ?? [])
    .filter((q) => q.request_id === quote.request_id)
    .sort((a, b) => b.version - a.version)
  const older = versions.filter((v) => v.version < quote.version)
  const newer = versions.find((v) => v.version > quote.version && v.status !== 'brouillon')
  const accepted = quote.status === 'accepte'
  const hasChanges = quote.amendments?.some((item) => item.status === 'accepte')
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6">
      <Link
        to={returnTo}
        className="text-accent text-body inline-flex w-fit items-center gap-1 hover:underline"
      >
        <ChevronLeft className="size-4" />
        Retour à la liste des devis
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Devis {quote.reference}</h1>
            <StatusBadge map={QUOTE_STATUS} status={quoteStatus(quote)} />
          </div>
          <p className="text-label-2 mt-2 text-sm">
            {quote.request_title} ·{' '}
            <Link
              className="hover:text-accent underline underline-offset-2"
              to={`/demandes/${quote.request_id}`}
            >
              {quote.request_reference}
            </Link>
            {accepted && quote.responded_at && ' · Accord du ' + formatDate(quote.responded_at)}
          </p>
        </div>
        {accepted && quote.project_id && (
          <Link className={buttonClass('primary', 'md', 'rounded-full')} to={`/projets/${quote.project_id}`}>
            Voir le projet associé <ArrowUpRight className="size-4" />
          </Link>
        )}
      </header>
      {quote.client_comment && tab !== 'Historique' && (
        <Alert tone="info" title={quote.status === 'refuse' ? 'Motif du refus' : 'Remarques du client'}>
          {quote.client_comment}
        </Alert>
      )}
      {accepted && !quote.project_id && (
        <Alert tone="info">Le projet associé est introuvable ou en préparation.</Alert>
      )}
      {newer ? (
        <Alert tone="warning" title="Une version plus récente existe">
          Cette version reste consultable, mais ne peut plus être acceptée.{' '}
          <Link to={`/devis/${newer.id}`} className="text-accent font-semibold hover:underline">
            Voir la version {newer.version}
          </Link>
        </Alert>
      ) : null}
      {quote.can_edit ? (
        <SettingsSection
          padded
          title="Élaborer le devis"
          description="Informations préremplies, prestations HT, conditions et aperçu du document."
        >
          <QuoteEditor
            key={quote.id}
            quote={quote}
            actions={(dirty) => (
              <>
                <Button
                  variant={dirty ? 'secondary' : 'primary'}
                  disabled={
                    dirty ||
                    !quote.lines.length ||
                    quote.tax_rate == null ||
                    quote.review_state === 'verification'
                  }
                  onClick={() => setConfirmSend(true)}
                >
                  Transmettre au client
                </Button>
                <Button variant="destructive-plain" onClick={() => setConfirmDelete(true)}>
                  Supprimer le brouillon
                </Button>
              </>
            )}
          />
        </SettingsSection>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
          <div className="flex min-w-0 flex-col gap-5">
            <nav
              aria-label="Rubriques du devis"
              className="bg-fill flex w-fit max-w-full gap-1 overflow-x-auto rounded-xl p-1"
            >
              {['Prestations', 'Conditions', 'Documents', 'Historique'].map((label) => (
                <Button
                  key={label}
                  size="sm"
                  variant="plain"
                  className={tab === label ? 'bg-surface text-label rounded-lg shadow-sm' : 'text-label-2'}
                  aria-pressed={tab === label}
                  onClick={() => setTab(label)}
                >
                  {label}
                </Button>
              ))}
            </nav>
            {tab === 'Prestations' && (
              <>
                <QuoteLots quote={quote} />
                {quote.details && (
                  <details className="border-separator border-t py-4">
                    <summary className="text-label-2 cursor-pointer font-medium">
                      Informations du projet et coordonnées
                    </summary>
                    <div className="mt-4">
                      <QuoteDocumentDetails quote={quote} />
                    </div>
                  </details>
                )}
                {accepted && <QuoteAmendments quote={quote} />}
              </>
            )}
            {tab === 'Conditions' &&
              (quote.notes || Object.values(quote.terms ?? {}).some(Boolean) ? (
                <QuoteTerms quote={quote} />
              ) : (
                <p>Aucune condition particulière renseignée.</p>
              ))}
            {tab === 'Documents' && (
              <SettingsSection padded title="Documents du devis">
                <p className="text-label-2 mb-3">PDF établi à partir des montants enregistrés.</p>
                <div className="flex flex-wrap gap-2">
                  <PdfButton quote={quote} preview />
                </div>
              </SettingsSection>
            )}
            {tab === 'Historique' && (
              <>
                <QuoteHistory quote={quote} versions={versions.length ? versions : [quote]} />
                {older.length > 0 && <QuoteComparison quote={quote} older={older} />}
              </>
            )}
          </div>
          <aside aria-label="Résumé du devis" className="min-w-0 max-lg:order-first lg:sticky lg:top-24">
            <Card className="flex flex-col gap-4 p-5">
              <QuoteFinancialSummary quote={quote} initial={hasChanges} />
              <p className="border-separator text-footnote text-label-2 border-t pt-3">
                {quote.client_name} · Valide jusqu’au {formatDate(quote.valid_until)}
              </p>
              {quote.is_expired && (
                <Alert tone="warning">
                  Ce devis a expiré. Contactez votre ingénieur pour une nouvelle version.
                </Alert>
              )}
              <div className="border-separator flex flex-col gap-2 border-t pt-3 print:hidden">
                {quote.can_respond && (
                  <>
                    <Button onClick={() => setDecision('accepter')}>Accepter le devis</Button>
                    <Button variant="secondary" onClick={() => setDecision('reviser')}>
                      Demander une révision
                    </Button>
                    <Button variant="destructive-plain" onClick={() => setDecision('refuser')}>
                      Refuser
                    </Button>
                  </>
                )}
                <OfferControls quote={quote} />
                <PdfButton quote={quote} />
              </div>
            </Card>
            {!accepted && <QuoteHouse quote={quote} />}
          </aside>
        </div>
      )}
      <RespondDialogs quote={quote} decision={decision} onClose={() => setDecision(null)} />
      <ConfirmDialog
        open={confirmSend}
        title="Transmettre le devis au client ?"
        description={`Total : ${formatQuoteAr(quote.total)}. Le devis ne sera plus modifiable ; le client est prévenu par email.`}
        confirmLabel="Transmettre"
        onClose={() => setConfirmSend(false)}
        onConfirm={async () => {
          try {
            await send.mutateAsync(undefined)
            notify('Devis transmis au client.')
          } catch (e) {
            notify(errorMessage(e), 'error')
          }
          setConfirmSend(false)
        }}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Supprimer ce brouillon ?"
        description="Le brouillon et ses lignes seront supprimés."
        confirmLabel="Supprimer"
        destructive
        onClose={() => setConfirmDelete(false)}
        onConfirm={async () => {
          try {
            await remove.mutateAsync(undefined)
            notify('Brouillon supprimé.')
            void navigate(`/demandes/${quote.request_id}`, { replace: true })
          } catch (e) {
            notify(errorMessage(e), 'error')
            setConfirmDelete(false)
          }
        }}
      />
    </div>
  )
}

/** Maison décrite par la demande : un devis reprend ses caractéristiques, quelle que soit la version. */
function QuoteHouse({ quote }: { quote: Quote }) {
  if (quote.details?.characteristics)
    return (
      <HouseIllustration
        {...specOf(quote.details.characteristics)}
        size="medium"
        note
        className="bg-surface-2 -mx-1 h-44 rounded-xl p-2"
      />
    )
  return <LegacyQuoteHouse requestId={quote.request_id} />
}
function LegacyQuoteHouse({ requestId }: { requestId: string }) {
  const demand = useDemand(requestId)
  if (!demand.data) return null
  return (
    <HouseIllustration
      {...specOf(demand.data)}
      size="medium"
      note
      className="bg-surface-2 -mx-1 h-44 rounded-xl p-2"
    />
  )
}
