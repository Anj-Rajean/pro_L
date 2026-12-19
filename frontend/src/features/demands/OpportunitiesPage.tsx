import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Card, PageHeader } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'

import { MatchingConversation } from './MatchingConversation'
import { INVITATION_LABELS, type Invitation } from './matchingTypes'
interface Opportunity {
  id: string
  reference: string
  title: string
  city: string
  region: string | null
  surface: number
  levels: number
  favorite: boolean
  application_status: string | null
  application_id?: string | null
}

export function OpportunitiesPage() {
  const client = useQueryClient()
  const [view, setView] = useState('all')
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [messages, setMessages] = useState<Record<string, string>>({})
  const opportunities = useQuery({
    queryKey: ['opportunities', view, q, page],
    queryFn: () => api<Opportunity[]>('/matching/opportunities', { query: { view, q, page } }),
  })
  const invitations = useQuery({
    queryKey: ['matching', 'invitations'],
    queryFn: () => api<Invitation[]>('/matching/invitations'),
  })
  const action = useMutation({
    mutationFn: ({
      path,
      body,
      method = 'POST',
    }: {
      path: string
      body?: unknown
      method?: 'POST' | 'PUT' | 'DELETE'
    }) => api(path, { method, body }),
    onSuccess: async () => {
      await client.invalidateQueries()
    },
  })
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Opportunités de construction"
        description="Consultez les annonces et invitations. Les coordonnées du client deviennent accessibles après confirmation de la prise en charge."
      />
      {opportunities.error || invitations.error || action.error ? (
        <Alert>{errorMessage(opportunities.error ?? invitations.error ?? action.error)}</Alert>
      ) : null}
      <Card>
        <h2 className="font-semibold">Invitations reçues</h2>
        {invitations.data?.length === 0 ? <p>Aucune invitation.</p> : null}
        {invitations.data?.map((row) => (
          <div key={row.id} className="my-4">
            <h3>
              {row.title} · {row.city}
            </h3>
            <p>{INVITATION_LABELS[row.status]}</p>
            {row.status === 'pending' ? (
              <>
                <p>Confirmez votre disponibilité avant de commencer la prospection.</p>
                <MatchingConversation requestId={row.request_id} engineerId={row.engineer_id} />
                <Button
                  loading={action.isPending}
                  onClick={() =>
                    action.mutate({
                      path: `/matching/invitations/${row.id}/respond`,
                      body: { decision: 'accept' },
                    })
                  }
                >
                  Accepter la prise en charge
                </Button>
                <Button
                  variant="secondary"
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate({
                      path: `/matching/invitations/${row.id}/respond`,
                      body: { decision: 'decline' },
                    })
                  }
                >
                  Refuser
                </Button>
              </>
            ) : row.status === 'accepted' || row.status === 'legacy' ? (
              <Link to={`/demandes/${row.request_id}`}>Consulter le dossier</Link>
            ) : null}
          </div>
        ))}
      </Card>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Vue des opportunités">
        {(
          [
            ['all', 'Toutes les opportunités'],
            ['compatible', 'Compatibles'],
            ['favorites', 'Enregistrées'],
            ['applications', 'Mes candidatures'],
          ] as const
        ).map(([value, label]) => (
          <Button
            key={value}
            variant={view === value ? 'primary' : 'secondary'}
            onClick={() => {
              setView(value)
              setPage(1)
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <Input
        label="Rechercher une opportunité"
        value={q}
        onChange={(event) => {
          setQ(event.target.value)
          setPage(1)
        }}
      />
      {opportunities.data?.map((row) => (
        <Card key={row.id}>
          <ReportOpportunity requestId={row.id} />
          <h2 className="font-semibold">
            {row.reference} · {row.title}
          </h2>
          <p>
            {row.city} · {row.region ?? 'Région non précisée'} · {row.surface} m² · {row.levels} niveau(x)
          </p>
          {row.application_status ? (
            <p>
              Candidature :{' '}
              {row.application_status === 'pending'
                ? 'en attente'
                : row.application_status === 'selected'
                  ? 'sélection provisoire'
                  : row.application_status === 'confirmed'
                    ? 'prise en charge confirmée'
                    : 'clôturée'}
            </p>
          ) : (
            <>
              <Textarea
                label={`Votre candidature pour ${row.reference}`}
                minLength={20}
                maxLength={2000}
                value={messages[row.id] ?? ''}
                onChange={(event) => setMessages({ ...messages, [row.id]: event.target.value })}
              />
              <Button
                disabled={action.isPending || (messages[row.id]?.trim().length ?? 0) < 20}
                onClick={() =>
                  action.mutate({
                    path: `/matching/opportunities/${row.id}/apply`,
                    body: { message: messages[row.id] },
                  })
                }
              >
                Envoyer ma candidature
              </Button>
            </>
          )}
          {row.application_status === 'pending' && row.application_id ? (
            <Button
              variant="secondary"
              disabled={action.isPending}
              onClick={() => action.mutate({ path: `/matching/applications/${row.application_id}/withdraw` })}
            >
              Retirer ma candidature
            </Button>
          ) : null}
          <Button
            variant="secondary"
            disabled={action.isPending}
            onClick={() =>
              action.mutate({
                path: `/matching/opportunities/${row.id}/favorite`,
                method: row.favorite ? 'DELETE' : 'PUT',
              })
            }
          >
            {row.favorite ? 'Retirer des favoris' : 'Enregistrer'}
          </Button>
        </Card>
      ))}
      {opportunities.data?.length === 0 ? <p>Aucune opportunité dans cette vue.</p> : null}
      <div className="flex gap-2">
        <Button variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
          Précédent
        </Button>
        <span>Page {page}</span>
        <Button
          variant="secondary"
          disabled={(opportunities.data?.length ?? 0) < 20}
          onClick={() => setPage(page + 1)}
        >
          Suivant
        </Button>
      </div>
    </div>
  )
}

function ReportOpportunity({ requestId }: { requestId: string }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const report = useMutation({
    mutationFn: () =>
      api(`/matching/opportunities/${requestId}/report`, { method: 'POST', body: { message: reason } }),
  })
  return (
    <div>
      <Button variant="secondary" onClick={() => setOpen(!open)}>
        Signaler l’annonce
      </Button>
      {open ? (
        <>
          <Textarea
            label="Motif du signalement"
            minLength={20}
            maxLength={2000}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          />
          <Button
            disabled={reason.trim().length < 20 || report.isPending || report.isSuccess}
            onClick={() => report.mutate()}
          >
            Transmettre le signalement
          </Button>
          {report.error ? <Alert>{errorMessage(report.error)}</Alert> : null}
          {report.isSuccess ? <p>Signalement transmis à la modération.</p> : null}
        </>
      ) : null}
    </div>
  )
}
