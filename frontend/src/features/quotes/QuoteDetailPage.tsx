import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { Breadcrumb } from '@/components/ui/Breadcrumb'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { FactList } from '@/components/ui/FactList'
import { Textarea } from '@/components/ui/Input'
import { Card, PageHeader, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
import { formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { HouseIllustration, specOf } from '@/components/house-illustration'

import { QUOTE_STATUS } from '../business/labels'
import { keys, useApiMutation, useDemand, useQuote, useQuotes } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import type { Quote } from '../business/types'
import { formatQuoteAr } from './amounts'
import { PdfButton } from './PdfButton'
import { QuoteEditor } from './QuoteEditor'
import { QuoteDocumentDetails, QuoteFinancialSummary } from './QuoteDocument'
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
        title={`Accepter le devis de ${formatQuoteAr(quote.total)} ?`}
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
              ['Montant total', formatQuoteAr(quote.total)],
              ['Valable jusqu’au', formatDate(quote.valid_until)],
            ]}
          />
          {quote.notes ? (
            <div>
              <p className="text-footnote text-label-2">Conditions et observations</p>
              <p className="text-body whitespace-pre-line">{quote.notes}</p>
            </div>
          ) : null}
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
  const { can } = useAuth()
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
  const isClient = can('quotes.respond')
  return (
    <div className="flex flex-col gap-6">
      <Breadcrumb
        items={[
          ...(isClient ? [{ label: 'Mon espace', to: '/espace' }] : []),
          { label: 'Devis', to: '/devis' },
          { label: quote.reference },
        ]}
      />
      <PageHeader
        title={`Devis ${quote.reference}`}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <StatusBadge map={QUOTE_STATUS} status={quote.is_expired ? 'expire' : quote.status} />
            <span>
              {quote.request_title} · demande{' '}
              <Link
                to={`/demandes/${quote.request_id}`}
                className="text-accent font-semibold hover:underline"
              >
                {quote.request_reference}
              </Link>
            </span>
          </span>
        }
        actions={quote.can_edit ? <PdfButton quote={quote} /> : null}
      />
      {quote.status === 'accepte' ? (
        <Alert
          tone="success"
          title={isClient ? 'Votre devis a été accepté.' : 'Le client a accepté ce devis.'}
        >
          {quote.project_id ? (
            <Link to={`/projets/${quote.project_id}`} className="text-success font-semibold underline">
              Accéder {isClient ? 'à mon' : 'au'} projet
            </Link>
          ) : (
            'Le projet est en préparation.'
          )}
        </Alert>
      ) : null}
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
                  disabled={dirty || !quote.lines.length || quote.tax_rate == null}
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
        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
          <div className="flex min-w-0 flex-col gap-6">
            <QuoteDocumentDetails quote={quote} />
            <QuoteLots quote={quote} />
            {quote.notes ? (
              <SettingsSection padded title="Conditions et observations">
                <p className="text-body whitespace-pre-line">{quote.notes}</p>
              </SettingsSection>
            ) : null}
            {older.length ? <QuoteComparison key={quote.id} quote={quote} older={older} /> : null}
            {versions.length > 1 || quote.client_comment ? (
              <QuoteHistory quote={quote} versions={versions.length ? versions : [quote]} />
            ) : null}
          </div>
          <aside aria-label="Récapitulatif" className="max-lg:order-first lg:sticky lg:top-28">
            <Card className="flex flex-col gap-5">
              <QuoteHouse quote={quote} />
              <QuoteFinancialSummary quote={quote} />
              <dl className="text-body flex flex-col gap-3">
                {(
                  [
                    ['Valable jusqu’au', formatDate(quote.valid_until)],
                    ['Transmis le', formatDateTime(quote.sent_at)],
                    ...(quote.responded_at ? [['Réponse le', formatDateTime(quote.responded_at)]] : []),
                    isClient ? ['Ingénieur', quote.engineer_name] : ['Client', quote.client_name],
                  ] as [string, string][]
                ).map(([label, value]) => (
                  <div key={label} className="flex flex-wrap justify-between gap-x-3">
                    <dt className="text-label-2">{label}</dt>
                    <dd className="text-right">{value}</dd>
                  </div>
                ))}
              </dl>
              {quote.is_expired ? (
                <Alert tone="warning">
                  Ce devis a expiré. Demandez une nouvelle version à votre ingénieur.
                </Alert>
              ) : null}
              <div className="flex flex-col gap-2 print:hidden">
                {quote.can_respond ? (
                  <>
                    <Button onClick={() => setDecision('accepter')}>Accepter le devis</Button>
                    <Button variant="secondary" onClick={() => setDecision('reviser')}>
                      Demander une révision
                    </Button>
                    <Button variant="destructive-plain" onClick={() => setDecision('refuser')}>
                      Refuser
                    </Button>
                  </>
                ) : null}
                <PdfButton quote={quote} />
              </div>
            </Card>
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
