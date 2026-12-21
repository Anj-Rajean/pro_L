import { useState } from 'react'
import { useNavigate } from 'react-router'
import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Input, Textarea } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { formatDate } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { keys, useApiMutation } from '../business/queries'
import type { Quote, Amendment } from '../business/types'
import { formatQuoteAr } from './amounts'

export function OfferControls({ quote }: { quote: Quote }) {
  const [withdraw, setWithdraw] = useState(false)
  const navigate = useNavigate()
  const { notify } = useToast()
  const change = useApiMutation<Quote, 'withdraw' | 'revise'>(
    (action) =>
      action === 'withdraw'
        ? { path: `/quotes/${quote.id}/withdraw`, method: 'POST' }
        : {
            path: `/demands/${quote.request_id}/quotes`,
            method: 'POST',
            body: { copy_previous: true, revision: true },
          },
    { invalidate: [keys.quotesAll, keys.demand(quote.request_id), keys.demandLists] },
  )
  return (
    <>
      {quote.can_revise && (
        <Button
          variant="secondary"
          loading={change.isPending}
          onClick={() => change.mutate('revise', { onSuccess: (q) => void navigate('/devis/' + q.id) })}
        >
          Créer une nouvelle version
        </Button>
      )}
      {quote.can_withdraw && (
        <Button variant="destructive-plain" disabled={change.isPending} onClick={() => setWithdraw(true)}>
          Retirer l’offre
        </Button>
      )}
      {change.error && <Alert>{errorMessage(change.error)}</Alert>}
      <ConfirmDialog
        open={withdraw}
        title="Retirer cette offre ?"
        description="Le client pourra encore consulter cette version. Il ne pourra plus l’accepter."
        destructive
        confirmLabel="Retirer"
        onClose={() => setWithdraw(false)}
        onConfirm={() => {
          setWithdraw(false)
          change.mutate('withdraw', { onSuccess: () => notify('Offre retirée.') })
        }}
      />
    </>
  )
}

type Proposal = { description: string; amount_ht: number; proposed_end: string | null }
type Answer = { amendment_id: string; decision: 'accepter' | 'refuser' }
const statuses = { envoye: 'En attente de décision', accepte: 'Accepté', refuse: 'Refusé' }

export function QuoteAmendments({ quote }: { quote: Quote }) {
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [end, setEnd] = useState('')
  const [choice, setChoice] = useState<{ item: Amendment; decision: Answer['decision'] } | null>(null)
  const { notify } = useToast()
  const action = useApiMutation<Quote, Proposal | Answer>(
    (body) => ({
      path: `/quotes/${quote.id}/amendments${'decision' in body ? '/respond' : ''}`,
      method: 'POST',
      body,
    }),
    {
      setData: (q) => keys.quote(q.id),
      invalidate: [keys.quoteLists, keys.projectsAll, keys.demand(quote.request_id)],
    },
  )
  const amendments = quote.amendments ?? []
  if (!quote.can_amend && !amendments.length) return null
  return (
    <SettingsSection title="Avenants" padded>
      <div className="grid gap-4">
        {amendments.map((a) => (
          <article className="border-separator grid gap-2 border-t pt-3" key={a.id}>
            <h4>
              {formatDate(a.created_at)} · {statuses[a.status]}
            </h4>
            <p className="whitespace-pre-line">{a.description}</p>
            <strong>
              {a.amount_ht > 0 ? '+' : ''}
              {formatQuoteAr(a.amount_ht)} HT
              {a.proposed_end ? ' · Fin proposée le ' + formatDate(a.proposed_end) : ''}
            </strong>
            {quote.can_answer_amendment && a.status === 'envoye' && (
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={action.isPending}
                  onClick={() => setChoice({ item: a, decision: 'accepter' })}
                >
                  Accepter l’avenant
                </Button>
                <Button
                  variant="secondary"
                  disabled={action.isPending}
                  onClick={() => setChoice({ item: a, decision: 'refuser' })}
                >
                  Refuser l’avenant
                </Button>
              </div>
            )}
          </article>
        ))}
        {amendments.some((a) => a.status === 'accepte') && (
          <strong>
            Total avec avenants acceptés ·{' '}
            {quote.revised_total_ht != null && formatQuoteAr(quote.revised_total_ht) + ' HT · '}
            {formatQuoteAr(quote.revised_total_ttc ?? quote.total)} TTC
          </strong>
        )}
        {quote.can_amend && (
          <details>
            <summary className="text-accent cursor-pointer font-semibold">Proposer un avenant</summary>
            <form
              className="grid gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                action.mutate(
                  { description, amount_ht: Number(amount), proposed_end: end || null },
                  {
                    onSuccess: () => {
                      setAmount('')
                      setEnd('')
                      setDescription('')
                      notify('Avenant proposé au client.')
                    },
                  },
                )
              }}
            >
              <Textarea
                label="Objet de l’avenant"
                value={description}
                required
                maxLength={2000}
                onChange={(e) => setDescription(e.target.value)}
              />
              <Input
                label="Variation du prix HT (Ar)"
                hint="Utilisez un nombre négatif pour une réduction et zéro si le prix reste identique."
                type="number"
                step="0.01"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
              <Input
                label="Nouvelle échéance (facultatif)"
                type="date"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
              <Button type="submit" loading={action.isPending}>
                Proposer un avenant
              </Button>
            </form>
          </details>
        )}
        {action.error && <Alert>{errorMessage(action.error)}</Alert>}
      </div>
      {choice && (
        <ConfirmDialog
          open
          title={choice.decision === 'accepter' ? 'Accepter cet avenant ?' : 'Refuser cet avenant ?'}
          description={choice.item.description}
          confirmLabel="Confirmer la décision"
          onClose={() => setChoice(null)}
          onConfirm={() => {
            action.mutate(
              { amendment_id: choice.item.id, decision: choice.decision },
              { onSuccess: () => notify('Décision enregistrée.') },
            )
            setChoice(null)
          }}
        >
          <p>
            {formatQuoteAr(choice.item.amount_ht)} HT
            {choice.item.proposed_end ? ' · Fin prévue le ' + formatDate(choice.item.proposed_end) : ''}
          </p>
        </ConfirmDialog>
      )}
    </SettingsSection>
  )
}
