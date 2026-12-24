import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Bookmark,
  Compass,
  Flag,
  Inbox,
  House,
  MapPin,
  RefreshCw,
  Search,
  Send,
  Sparkles,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { Input, Textarea } from '@/components/ui/Input'
import { Card, PageHeader } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { constructionLabel, finishLabel, formatNumber, levelsLabel, roofLabel } from '../business/labels'
import { monthLabel } from './demandMonth'
import { MatchingConversation } from './MatchingConversation'
import { INVITATION_LABELS, type Invitation, type ProjectFeatures } from './matchingTypes'

const views = [
  ['all', 'Toutes les opportunités', Compass, 'Aucune annonce disponible pour le moment.'],
  ['compatible', 'Compatibles', Sparkles, 'Aucune annonce compatible pour le moment.'],
  ['favorites', 'Enregistrées', Bookmark, 'Enregistrez une annonce pour la retrouver ici.'],
  ['applications', 'Mes candidatures', Send, 'Vous n’avez pas encore envoyé de candidature.'],
] as const

const statuses: Record<string, string> = {
  pending: 'en attente',
  selected: 'sélection provisoire',
  confirmed: 'prise en charge confirmée',
  withdrawn: 'retirée',
  rejected: 'refusée',
}

interface Opportunity extends ProjectFeatures {
  created_at: string
  id: string
  reference: string
  title: string
  city: string
  favorite: boolean
  application_status: string | null
  application_id?: string | null
}

function ProjectDetails({ project }: { project: ProjectFeatures }) {
  const facts = [
    ['Surface habitable', `${formatNumber(project.surface)} m²`],
    ['Terrain', project.land_area != null ? `${formatNumber(project.land_area)} m²` : 'Non précisé'],
    ['Niveaux', levelsLabel(project.levels)],
    ['Pièces', String(project.rooms)],
    ['Structure', constructionLabel(project.construction_type)],
    ['Toiture', roofLabel(project.roof_type)],
    ['Finition', finishLabel(project.finish_level)],
    ['Début souhaité', project.desired_start ? monthLabel(project.desired_start) : 'Non précisé'],
  ] as const

  return (
    <div className="bg-fill @container rounded-2xl p-4">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
        <House aria-hidden="true" className="text-accent size-4" />
        Caractéristiques du projet
        {project.house_model && (
          <span className="text-accent text-footnote">Modèle {project.house_model}</span>
        )}
      </h3>
      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-3 @2xl:grid-cols-4">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt className="text-label-2 text-footnote">{label}</dt>
            <dd className="text-sm font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export function OpportunitiesPage() {
  const client = useQueryClient()
  const [view, setView] = useState<(typeof views)[number][0]>('all')
  const [q, setQ] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const [page, setPage] = useState(1)
  const [messages, setMessages] = useState<Record<string, string>>({})
  const opportunities = useQuery({
    refetchInterval: 30000,
    queryKey: ['opportunities', view, q, page],
    queryFn: () => api<Opportunity[]>('/matching/opportunities', { query: { view, q, page } }),
  })
  const invitations = useQuery({
    refetchInterval: 30000,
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
  const pending = invitations.data?.filter((row) => row.status === 'pending') ?? []
  const previous = invitations.data?.filter((row) => row.status !== 'pending') ?? []
  const refreshing = opportunities.isFetching || invitations.isFetching
  return (
    <div className="@container flex min-w-0 flex-col gap-5">
      <PageHeader
        title="Opportunités "
        description="Trouvez un projet et suivez vos candidatures. Les coordonnées du client sont accessibles après confirmation de la prise en charge."
        actions={
          <Button
            variant="secondary"
            size="sm"
            loading={refreshing}
            icon={<RefreshCw aria-hidden="true" className="size-4" />}
            onClick={() => {
              void opportunities.refetch()
              void invitations.refetch()
            }}
          >
            Actualiser
          </Button>
        }
      />
      {opportunities.error || invitations.error || action.error ? (
        <Alert>{errorMessage(opportunities.error ?? invitations.error ?? action.error)}</Alert>
      ) : null}
      <Card className="grid gap-3 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <span className="bg-accent-soft text-accent grid size-9 place-items-center rounded-xl">
            <Inbox className="size-5" aria-hidden="true" />
          </span>
          <h2 className="font-semibold">Invitations reçues</h2>
          {invitations.data && (
            <span className="text-footnote text-label-2 ml-auto">
              {pending.length ? `${pending.length} en attente` : 'Aucune en attente'}
            </span>
          )}
        </div>
        {pending.map((row) => (
          <article key={row.id} className="border-separator border-t pt-4 [overflow-wrap:anywhere]">
            <h3 className="text-headline font-semibold">{row.title}</h3>
            <p className="text-label-2 text-sm">
              {row.city}
              {row.features?.region && `, ${row.features.region}`}
              {row.expires_at && ` · Réponse attendue avant le ${formatDateTime(row.expires_at)}`}
            </p>
            {row.features && (
              <div className="mt-3">
                <ProjectDetails project={row.features} />
              </div>
            )}
            <MatchingConversation requestId={row.request_id} engineerId={row.engineer_id} />
            <div className="flex flex-wrap gap-2">
              <Button
                className="h-auto min-h-11 py-2 whitespace-normal"
                disabled={action.isPending}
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
            </div>
          </article>
        ))}
        {(showHistory ? previous : previous.slice(0, 2)).map((row) => (
          <div
            key={row.id}
            className="border-separator flex flex-wrap items-center justify-between gap-3 border-t pt-3 text-sm"
          >
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <h3 className="font-medium">
                {row.title} · {row.city}
              </h3>
              <p className="text-label-2">{INVITATION_LABELS[row.status] ?? 'Invitation clôturée'}</p>
            </div>
            {['accepted', 'legacy'].includes(row.status) && (
              <Link className={buttonClass('plain', 'sm')} to={`/demandes/${row.request_id}`}>
                Consulter le dossier
              </Link>
            )}
          </div>
        ))}
        {previous.length > 2 && (
          <Button
            variant="plain"
            size="sm"
            aria-expanded={showHistory}
            onClick={() => setShowHistory(!showHistory)}
          >
            {showHistory ? 'Réduire l’historique' : `Voir tout l’historique (${previous.length})`}
          </Button>
        )}
      </Card>
      <div className="grid gap-3">
        <div
          className="bg-fill grid grid-cols-2 gap-1 rounded-2xl p-1 @3xl:flex"
          role="group"
          aria-label="Vue des opportunités"
        >
          {views.map(([value, label, Icon]) => (
            <button
              key={value}
              type="button"
              aria-pressed={view === value}
              className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl px-2 py-2 text-sm font-medium transition-colors @3xl:flex-auto ${view === value ? 'bg-surface text-accent shadow-card' : 'text-label-2 hover:bg-surface/60'}`}
              onClick={() => {
                setView(value)
                setPage(1)
              }}
            >
              <Icon className="hidden size-4 shrink-0 @md:block" aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <div className="relative">
          <Search
            className="text-label-3 pointer-events-none absolute top-3 left-4 size-5"
            aria-hidden="true"
          />
          <Input
            label="Rechercher une opportunité"
            hideLabel
            type="search"
            maxLength={100}
            placeholder="Rechercher par titre"
            className="[&_input]:pl-12"
            value={q}
            onChange={(event) => {
              setQ(event.target.value)
              setPage(1)
            }}
          />
        </div>
      </div>
      {opportunities.isPending && (
        <p role="status" className="text-label-2 text-center">
          Chargement des opportunités…
        </p>
      )}
      <div className="grid gap-4 empty:hidden @3xl:grid-cols-2">
        {opportunities.data?.map((row) => {
          const message = messages[row.id] ?? ''
          const remaining = 20 - message.trim().length
          return (
            <Card
              key={row.id}
              className="shadow-card flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere] sm:p-5"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-footnote text-label-2">
                    {row.reference} · {formatDate(row.created_at)}
                  </p>
                  <h2 className="text-headline mt-1 font-semibold">{row.title}</h2>
                </div>
                <Button
                  variant={row.favorite ? 'secondary' : 'plain'}
                  className="text-accent size-11 shrink-0 p-0"
                  aria-label={row.favorite ? 'Retirer des favoris' : 'Enregistrer'}
                  title={row.favorite ? 'Retirer des favoris' : 'Enregistrer'}
                  disabled={action.isPending}
                  onClick={() =>
                    action.mutate({
                      path: `/matching/opportunities/${row.id}/favorite`,
                      method: row.favorite ? 'DELETE' : 'PUT',
                    })
                  }
                >
                  <Bookmark
                    aria-hidden="true"
                    className="size-5"
                    fill={row.favorite ? 'currentColor' : 'none'}
                  />
                </Button>
              </div>
              <p className="text-label-2 flex items-center gap-1.5 text-sm">
                <MapPin className="text-accent size-4 shrink-0" aria-hidden="true" />
                {row.city}
                {row.region && `, ${row.region}`}
              </p>
              <ProjectDetails project={row} />
              <div className="border-separator mt-auto grid gap-3 border-t pt-4">
                {row.application_status ? (
                  <>
                    <p
                      role="status"
                      className="bg-accent-soft text-accent w-fit rounded-full px-3 py-1.5 text-sm font-medium"
                    >
                      Candidature : {statuses[row.application_status] ?? 'clôturée'}
                    </p>
                    {row.application_status === 'pending' && row.application_id && (
                      <Button
                        variant="secondary"
                        disabled={action.isPending}
                        onClick={() =>
                          action.mutate({ path: `/matching/applications/${row.application_id}/withdraw` })
                        }
                      >
                        Retirer ma candidature
                      </Button>
                    )}
                  </>
                ) : (
                  <>
                    <Textarea
                      label={`Votre candidature pour ${row.reference}`}
                      rows={3}
                      minLength={20}
                      maxLength={2000}
                      placeholder="Présentez votre expérience et vos disponibilités…"
                      hint={
                        remaining > 0
                          ? `Encore ${remaining} caractère${remaining === 1 ? '' : 's'} minimum`
                          : `${message.length} / 2 000 caractères`
                      }
                      value={message}
                      onChange={(event) => setMessages({ ...messages, [row.id]: event.target.value })}
                    />
                    <Button
                      icon={<Send className="size-4" aria-hidden="true" />}
                      className="h-auto min-h-11 py-2 whitespace-normal"
                      disabled={action.isPending || remaining > 0}
                      onClick={() =>
                        action.mutate({
                          path: `/matching/opportunities/${row.id}/apply`,
                          body: { message: message.trim() },
                        })
                      }
                    >
                      Envoyer ma candidature
                    </Button>
                  </>
                )}
                <ReportOpportunity requestId={row.id} />
              </div>
            </Card>
          )
        })}
      </div>
      {opportunities.data?.length === 0 && (
        <Card className="text-label-2 flex flex-col items-center gap-3 text-center">
          <Compass className="text-accent size-8" aria-hidden="true" />
          <p role="status">
            {page > 1
              ? 'Aucune autre opportunité.'
              : q
                ? 'Aucun titre ne correspond à votre recherche.'
                : views.find(([value]) => value === view)?.[3]}
          </p>
          {q && (
            <Button
              variant="plain"
              onClick={() => {
                setQ('')
                setPage(1)
              }}
            >
              Effacer la recherche
            </Button>
          )}
        </Card>
      )}
      {(page > 1 || opportunities.data?.length === 20) && (
        <div className="flex flex-wrap items-center justify-center gap-3 text-sm">
          <Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
            Précédent
          </Button>
          <span>Page {page}</span>
          <Button
            size="sm"
            variant="secondary"
            disabled={opportunities.data?.length !== 20}
            onClick={() => setPage(page + 1)}
          >
            Suivant
          </Button>
        </div>
      )}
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
    <div className="grid gap-3">
      <Button
        variant="plain"
        size="sm"
        className="text-label-2 justify-self-center"
        icon={<Flag className="size-3.5" aria-hidden="true" />}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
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
