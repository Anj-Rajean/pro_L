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
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { cn } from '@/lib/cn'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { MoreOptions } from '../planning/MoreOptions'
import { RecordHouse } from '../architecture/RecordHouse'

import { QUOTE_STATUS, statusOf } from '../business/labels'
import { keys, useApiMutation, useDemand, useQuote, useQuotes } from '../business/queries'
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
      setError('Dites ce que vous voulez changer.')
      return
    }
    try {
      const result = await respond.mutateAsync({ decision: d, comment: comment.trim() || null })
      close()
      if (d === 'accepter' && result.project_id) {
        notify('Devis accepté. Votre projet est créé.')
        void navigate(`/projets/${result.project_id}`)
      } else {
        notify(d === 'refuser' ? 'Devis refusé.' : 'Vos remarques sont envoyées à l’ingénieur.')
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
        description="Votre accord est définitif. Il crée votre projet et écarte les autres versions du devis."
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
            ? 'L’ingénieur préparera une nouvelle version à partir de vos remarques.'
            : 'Dites pourquoi à l’ingénieur, si vous le souhaitez.'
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
            Une finition, une quantité, un travail à ajouter ou à retirer, une question.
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
  const [showProject, setShowProject] = useState(false)
  const [showHistory, setShowHistory] = useState(false)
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
    <div
      className={cn(
        'mx-auto flex w-full min-w-0 flex-col gap-10 pb-10',
        quote.can_edit ? 'max-w-5xl' : 'max-w-3xl',
      )}
    >
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 print:hidden">
        <Link
          to={returnTo}
          className="text-label-2 hover:text-label text-body inline-flex items-center gap-1"
        >
          <ChevronLeft className="size-4" aria-hidden="true" />
          Retour à la liste des devis
        </Link>
        {!quote.can_edit && (
          <div className="-mr-4 max-sm:-ml-4">
            <PdfButton quote={quote} variant="plain" />
          </div>
        )}
      </div>
      <header>
        <p className="text-body text-label-2">
          Devis {quote.reference} ·{' '}
          <span className="text-label">{statusOf(QUOTE_STATUS, quoteStatus(quote)).label}</span>
          {accepted && quote.responded_at && ' le ' + formatDate(quote.responded_at)}
        </p>
        <h1 className="text-title1 sm:text-large mt-2 font-semibold tracking-tight wrap-anywhere">
          {quote.request_title}
        </h1>
        {!quote.can_edit && (
          <p className="text-body text-label-2 mt-3">
            Pour {quote.client_name}. Valable jusqu’au {formatDate(quote.valid_until)}. Demande{' '}
            <Link
              className="hover:text-label underline underline-offset-4"
              to={`/demandes/${quote.request_id}`}
            >
              {quote.request_reference}
            </Link>
            .
          </p>
        )}
        {accepted && quote.project_id && (
          <Link className={buttonClass('emphasis', 'md', 'mt-6')} to={`/projets/${quote.project_id}`}>
            Voir le projet <ArrowUpRight className="size-4" aria-hidden="true" />
          </Link>
        )}
      </header>
      {quote.client_comment && !showHistory && (
        <Alert tone="info" title={quote.status === 'refuse' ? 'Motif du refus' : 'Remarques du client'}>
          {quote.client_comment}
        </Alert>
      )}
      {accepted && !quote.project_id && <Alert tone="info">Le projet n’est pas encore disponible.</Alert>}
      {newer ? (
        <Alert tone="warning" title="Il existe une version plus récente">
          Vous pouvez relire celle-ci, mais plus l’accepter.{' '}
          <Link to={`/devis/${newer.id}`} className="text-accent font-semibold hover:underline">
            Voir la version {newer.version}
          </Link>
        </Alert>
      ) : null}
      {quote.can_edit ? (
        <QuoteEditor
          key={quote.id}
          quote={quote}
          onDelete={() => setConfirmDelete(true)}
          actions={(dirty) => (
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
          )}
        />
      ) : (
        <>
          {quote.can_answer_amendment && <QuoteAmendments quote={quote} />}
          <div>
            <QuoteLots quote={quote} />
            <QuoteFinancialSummary quote={quote} initial={hasChanges} />
          </div>
          {accepted && !quote.can_answer_amendment && <QuoteAmendments quote={quote} />}
          <QuoteTerms quote={quote} />
          {quote.is_expired && (
            <Alert tone="warning">Ce devis a expiré. Demandez une nouvelle version à votre ingénieur.</Alert>
          )}
          <div className="flex flex-wrap items-center gap-x-2 gap-y-3 empty:hidden print:hidden">
            {quote.can_respond && (
              <>
                <Button className="max-sm:w-full" onClick={() => setDecision('accepter')}>
                  Accepter le devis
                </Button>
                <Button variant="plain" onClick={() => setDecision('reviser')}>
                  Demander une révision
                </Button>
                <Button variant="destructive-plain" onClick={() => setDecision('refuser')}>
                  Refuser
                </Button>
              </>
            )}
            <OfferControls quote={quote} />
          </div>
          <div className="print:hidden">
            <MoreOptions title="Le projet" open={showProject} onToggle={() => setShowProject(!showProject)}>
              {showProject && (
                <div className="grid grid-cols-1 gap-8 pb-6">
                  {!accepted && <QuoteHouse quote={quote} />}
                  <QuoteDocumentDetails quote={quote} />
                </div>
              )}
            </MoreOptions>
            <MoreOptions title="Historique" open={showHistory} onToggle={() => setShowHistory(!showHistory)}>
              {showHistory && (
                <div className="grid grid-cols-1 gap-8 pb-6">
                  <QuoteHistory quote={quote} versions={versions.length ? versions : [quote]} />
                  {older.length > 0 && <QuoteComparison quote={quote} older={older} />}
                </div>
              )}
            </MoreOptions>
          </div>
        </>
      )}
      <RespondDialogs quote={quote} decision={decision} onClose={() => setDecision(null)} />
      <ConfirmDialog
        open={confirmSend}
        title="Transmettre le devis au client ?"
        description={`Le client recevra ce devis de ${formatQuoteAr(quote.total)} par email. Vous ne pourrez plus le modifier.`}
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
        description="Vous ne pourrez pas le récupérer."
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
  if (quote.details?.characteristics) return <RecordHouse record={quote.details.characteristics} />
  return <LegacyQuoteHouse requestId={quote.request_id} />
}
function LegacyQuoteHouse({ requestId }: { requestId: string }) {
  const demand = useDemand(requestId)
  if (!demand.data) return null
  return <RecordHouse record={demand.data} />
}
