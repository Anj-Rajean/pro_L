import { ArrowLeft, FileDown, HardHat, Printer } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Textarea } from '@/components/ui/Input'
import { Card, PageHeader, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { apiBlob } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { formatAr, formatNumber, QUOTE_STATUS } from '../business/labels'
import { keys, useApiMutation, useQuote } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import type { Quote } from '../business/types'
import { QuoteEditor } from './QuoteEditor'

/** Télécharge le PDF généré par le serveur (jeton en en-tête, jamais dans l'URL). */
function PdfButton({ quote }: { quote: Quote }) {
  const { notify } = useToast()
  const [busy, setBusy] = useState(false)
  const download = async () => {
    setBusy(true)
    try {
      const blob = await apiBlob(`/quotes/${quote.id}/pdf`)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = `${quote.reference}.pdf`
      document.body.append(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (error) {
      notify(errorMessage(error), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Button
      variant="secondary"
      loading={busy}
      icon={<FileDown className="size-4" aria-hidden="true" />}
      onClick={() => void download()}
    >
      Télécharger le PDF
    </Button>
  )
}

function QuoteTable({ quote }: { quote: Quote }) {
  return (
    <div className="relative overflow-x-auto">
      <table className="text-body w-full">
        <caption className="sr-only">Lignes du devis {quote.reference}</caption>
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
          {quote.lines.map((l) => (
            <tr key={l.id} className="border-separator border-t">
              <td className="py-2.5">
                {l.designation}
                {/* Sur mobile, quantité et prix passent sous la désignation : le montant reste visible. */}
                <span className="text-footnote text-label-2 block tabular-nums sm:hidden">
                  {`${formatNumber(l.quantity)} ${l.unit} × ${formatAr(l.unit_price)}`}
                </span>
              </td>
              <td className="hidden py-2.5 pl-4 text-right whitespace-nowrap tabular-nums sm:table-cell">
                {formatNumber(l.quantity)} {l.unit}
              </td>
              <td className="hidden py-2.5 pl-4 text-right whitespace-nowrap tabular-nums sm:table-cell">
                {formatAr(l.unit_price)}
              </td>
              <td className="py-2.5 pl-4 text-right whitespace-nowrap tabular-nums">{formatAr(l.amount)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-separator border-t-2">
            <th scope="row" className="py-3 text-left font-semibold">
              Total
            </th>
            <td colSpan={2} className="hidden sm:table-cell" />
            <td className="text-headline py-3 pl-4 text-right font-bold whitespace-nowrap tabular-nums">
              {formatAr(quote.total)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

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
  const [error, setError] = useState<string | null>(null)
  const respond = useApiMutation<Quote, { decision: Decision; comment: string | null }>(
    (body) => ({ path: `/quotes/${quote.id}/respond`, method: 'POST', body }),
    {
      setData: (q) => keys.quote(q.id),
      invalidate: [keys.quoteLists, keys.demand(quote.request_id), keys.projectsAll, keys.demandLists],
    },
  )
  const submit = async (d: Decision) => {
    if (d === 'reviser' && !comment.trim()) {
      setError('Précisez les modifications souhaitées.')
      return
    }
    try {
      const result = await respond.mutateAsync({ decision: d, comment: comment.trim() || null })
      onClose()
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
        title={`Accepter le devis de ${formatAr(quote.total)} ?`}
        description="L’acceptation est définitive : les autres versions ne pourront plus être acceptées et le projet de construction est créé."
        confirmLabel="Accepter le devis"
        onClose={onClose}
        onConfirm={() => submit('accepter')}
      >
        {error ? <Alert>{error}</Alert> : null}
      </ConfirmDialog>
      <Dialog
        open={decision === 'refuser' || decision === 'reviser'}
        onClose={onClose}
        title={decision === 'reviser' ? 'Demander une révision' : 'Refuser le devis'}
        description={
          decision === 'reviser'
            ? 'L’ingénieur préparera une nouvelle version tenant compte de vos remarques.'
            : 'Vous pouvez expliquer votre décision à l’ingénieur.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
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
  const query = useQuote(id)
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
  return (
    <div className="flex flex-col gap-6">
      <Link
        to={`/demandes/${quote.request_id}`}
        className="text-accent text-body flex items-center gap-1 hover:underline max-md:min-h-11 print:hidden"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        {quote.request_reference} · {quote.request_title}
      </Link>
      <PageHeader
        title={`Devis ${quote.reference}`}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge map={QUOTE_STATUS} status={quote.is_expired ? 'expire' : quote.status} />
            <span>
              Client : {quote.client_name} · Ingénieur : {quote.engineer_name}
            </span>
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            <PdfButton quote={quote} />
            {quote.status !== 'brouillon' ? (
              <Button
                variant="secondary"
                icon={<Printer className="size-4" aria-hidden="true" />}
                onClick={() => window.print()}
              >
                Imprimer
              </Button>
            ) : null}
          </div>
        }
      />
      {quote.project_id ? (
        <Link
          to={`/projets/${quote.project_id}`}
          className="rounded-card bg-success-soft text-success flex items-center gap-2 p-4 font-semibold print:hidden"
        >
          <HardHat className="size-5" aria-hidden="true" />
          Devis accepté : voir le projet de construction
        </Link>
      ) : null}
      {quote.client_comment ? (
        <Alert tone="info" title="Commentaire du client">
          {quote.client_comment}
        </Alert>
      ) : null}
      {quote.can_edit ? (
        <SettingsSection padded title="Lignes du devis" description="Montant = quantité × prix unitaire.">
          <QuoteEditor
            key={quote.id}
            quote={quote}
            actions={(dirty) => (
              <>
                <Button
                  variant="secondary"
                  disabled={dirty || !quote.lines.length}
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
        <Card className="flex flex-col gap-4">
          <QuoteTable quote={quote} />
          {quote.notes ? <p className="text-body text-label-2 whitespace-pre-line">{quote.notes}</p> : null}
          <dl className="text-footnote text-label-2 flex flex-wrap gap-x-6 gap-y-1">
            <div>
              <dt className="inline">Valable jusqu’au : </dt>
              <dd className="inline">{formatDate(quote.valid_until)}</dd>
            </div>
            <div>
              <dt className="inline">Transmis le : </dt>
              <dd className="inline">{formatDateTime(quote.sent_at)}</dd>
            </div>
            {quote.responded_at ? (
              <div>
                <dt className="inline">Réponse le : </dt>
                <dd className="inline">{formatDateTime(quote.responded_at)}</dd>
              </div>
            ) : null}
          </dl>
        </Card>
      )}
      {quote.is_expired ? (
        <Alert tone="warning">Ce devis a expiré. Demandez une nouvelle version à votre ingénieur.</Alert>
      ) : null}
      {quote.can_respond ? (
        <div className="flex flex-wrap gap-3 print:hidden">
          <Button size="lg" onClick={() => setDecision('accepter')}>
            Accepter le devis
          </Button>
          <Button size="lg" variant="secondary" onClick={() => setDecision('reviser')}>
            Demander une révision
          </Button>
          <Button size="lg" variant="destructive-plain" onClick={() => setDecision('refuser')}>
            Refuser
          </Button>
        </div>
      ) : null}
      <RespondDialogs quote={quote} decision={decision} onClose={() => setDecision(null)} />
      <ConfirmDialog
        open={confirmSend}
        title="Transmettre le devis au client ?"
        description={`Total : ${formatAr(quote.total)}. Le devis ne sera plus modifiable ; le client est prévenu par email.`}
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
