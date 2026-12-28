import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Bookmark, ChevronDown } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { Textarea } from '@/components/ui/Input'
import { paramTabs } from '@/components/ui/paramTabs'
import { PageHeader } from '@/components/ui/Settings'
import { Alert, EmptyState } from '@/components/ui/States'
import { TabNav } from '@/components/ui/TabNav'
import { Toolbar } from '@/components/ui/Toolbar'
import { api } from '@/lib/api'
import { cn } from '@/lib/cn'
import { formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { useDebounced } from '@/lib/useDebounced'
import { useUrlParams } from '@/lib/useUrlParams'

import { RecordHouse } from '../architecture/RecordHouse'
import { constructionLabel, finishLabel, formatNumber, levelsLabel, roofLabel } from '../business/labels'
import { monthLabel } from './demandMonth'
import { MatchingConversation } from './MatchingConversation'
import { INVITATION_LABELS, type Invitation, type ProjectFeatures } from './matchingTypes'

const VIEWS = [
  { key: 'all', label: 'Toutes', empty: 'Aucune annonce pour le moment.' },
  { key: 'compatible', label: 'Compatibles', empty: 'Aucune annonce compatible pour le moment.' },
  { key: 'favorites', label: 'Enregistrées', empty: 'Enregistrez une annonce pour la retrouver ici.' },
  { key: 'applications', label: 'Mes candidatures', empty: 'Vous n’avez pas encore envoyé de candidature.' },
] as const

const APPLICATION_LABELS: Record<string, string> = {
  pending: 'Candidature envoyée',
  selected: 'Sélection provisoire',
  confirmed: 'Prise en charge confirmée',
  withdrawn: 'Candidature retirée',
  rejected: 'Candidature refusée',
}

const PAGE_SIZE = 20
const MIN_MESSAGE = 20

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

interface Action {
  /** Ligne concernée : l'attente et l'erreur s'affichent sur elle. */
  id: string
  path: string
  body?: unknown
  method?: 'POST' | 'PUT' | 'DELETE'
}

/** Ce qui décide d'ouvrir une annonce ou non : le lieu, la taille et la date. */
function summary(city: string, project: ProjectFeatures | null) {
  return [
    project?.region && project.region !== city ? `${city}, ${project.region}` : city,
    project && `${formatNumber(project.surface)} m²`,
    project && levelsLabel(project.levels),
    project?.desired_start && `début ${monthLabel(project.desired_start)}`,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Le reste du projet, sans répéter la ligne de résumé ni montrer ce qui manque. */
function ProjectFacts({ project, extra = [] }: { project: ProjectFeatures; extra?: [string, string][] }) {
  const facts: [string, string][] = [
    ...(project.house_model ? [['Modèle', project.house_model] as [string, string]] : []),
    ...(project.land_area != null
      ? [['Terrain', `${formatNumber(project.land_area)} m²`] as [string, string]]
      : []),
    ['Pièces', String(project.rooms)],
    ['Structure', constructionLabel(project.construction_type)],
    ['Toiture', roofLabel(project.roof_type)],
    ['Finition', finishLabel(project.finish_level)],
    ...extra,
  ]
  return (
    <dl className="grid grid-cols-2 gap-x-8 gap-y-4 sm:grid-cols-4">
      {facts.map(([label, value]) => (
        <div key={label} className="min-w-0">
          <dt className="text-footnote text-label-2">{label}</dt>
          <dd className="text-body wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function House({ project, className }: { project: ProjectFeatures; className: string }) {
  return (
    <div aria-hidden="true" className={cn('shrink-0', className)}>
      <RecordHouse card record={project} className="size-full" />
    </div>
  )
}

/** Une réponse est attendue : l'invitation passe avant les annonces. */
function PendingInvitation({
  row,
  busy,
  error,
  onRespond,
}: {
  row: Invitation
  busy: boolean
  error: ReactNode
  onRespond: (decision: 'accept' | 'decline') => void
}) {
  return (
    <article className="border-separator flex flex-col gap-6 border-b pb-8">
      <div className="flex items-center gap-6">
        <div className="min-w-0 flex-1">
          <h3 className="text-title2 font-semibold tracking-tight wrap-anywhere">{row.title}</h3>
          <p className="text-body text-label-2 mt-1 wrap-anywhere">{summary(row.city, row.features)}</p>
          {row.expires_at ? (
            <p className="text-body mt-1">Répondez avant le {formatDateTime(row.expires_at)}.</p>
          ) : null}
        </div>
        {row.features ? <House project={row.features} className="h-32 w-48 max-sm:hidden" /> : null}
      </div>
      {row.features ? <ProjectFacts project={row.features} /> : null}
      {error}
      <div className="flex flex-wrap gap-3">
        <Button className="max-sm:w-full" disabled={busy} onClick={() => onRespond('accept')}>
          Accepter la prise en charge
        </Button>
        <Button
          variant="secondary"
          className="max-sm:w-full"
          disabled={busy}
          onClick={() => onRespond('decline')}
        >
          Refuser
        </Button>
      </div>
      <div className="-my-4">
        <MatchingConversation requestId={row.request_id} engineerId={row.engineer_id} />
      </div>
    </article>
  )
}

function OpportunityRow({
  row,
  open,
  onToggle,
  message,
  onMessage,
  action,
  busy,
  error,
}: {
  row: Opportunity
  open: boolean
  onToggle: () => void
  message: string
  onMessage: (value: string) => void
  action: (action: Action) => void
  busy: boolean
  error: ReactNode
}) {
  const id = useId()
  const remaining = MIN_MESSAGE - message.trim().length
  return (
    <li className="border-separator border-t first:border-0">
      <article>
        <div className="group relative flex items-center gap-4 py-4 sm:gap-6">
          <House project={row} className="h-16 w-20 sm:h-20 sm:w-28" />
          <div className="min-w-0 flex-1">
            <h2 className="text-headline font-semibold wrap-anywhere">
              {/* Toute la ligne ouvre l'annonce ; le signet reste cliquable au-dessus. */}
              <button
                type="button"
                aria-expanded={open}
                aria-controls={open ? id : undefined}
                onClick={onToggle}
                className="text-left group-hover:underline after:absolute after:inset-0 after:content-['']"
              >
                {row.title}
              </button>
            </h2>
            <p className="text-body text-label-2 mt-0.5 wrap-anywhere">{summary(row.city, row)}</p>
            {row.application_status ? (
              <p role="status" className="text-body mt-0.5 font-medium">
                {APPLICATION_LABELS[row.application_status] ?? 'Candidature clôturée'}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            aria-label={row.favorite ? 'Retirer des annonces enregistrées' : 'Enregistrer'}
            title={row.favorite ? 'Retirer des annonces enregistrées' : 'Enregistrer'}
            disabled={busy}
            onClick={() =>
              action({
                id: row.id,
                path: `/matching/opportunities/${row.id}/favorite`,
                method: row.favorite ? 'DELETE' : 'PUT',
              })
            }
            className="text-label-2 hover:text-label relative z-10 grid size-11 shrink-0 place-items-center"
          >
            <Bookmark aria-hidden="true" className="size-5" fill={row.favorite ? 'currentColor' : 'none'} />
          </button>
          <ChevronDown
            aria-hidden="true"
            className={cn(
              'text-label-3 size-4 shrink-0 transition-transform max-sm:hidden',
              open && 'rotate-180',
            )}
          />
        </div>
        {error}
        {open ? (
          <div id={id} className="expand">
            <div className="flex flex-col gap-6 pt-2 pb-8 sm:pl-34">
              <ProjectFacts
                project={row}
                extra={[
                  ['Publiée le', formatDate(row.created_at)],
                  ['Référence', row.reference],
                ]}
              />
              {!row.application_status ? (
                <div className="flex max-w-2xl flex-col gap-3">
                  <Textarea
                    label="Votre candidature"
                    rows={4}
                    minLength={MIN_MESSAGE}
                    maxLength={2000}
                    hint={
                      remaining > 0
                        ? `Votre expérience et vos disponibilités, en ${MIN_MESSAGE} caractères au moins.`
                        : 'Le client lira ce message avant de choisir.'
                    }
                    value={message}
                    onChange={(event) => onMessage(event.target.value)}
                  />
                  <Button
                    className="self-start max-sm:w-full"
                    disabled={busy || remaining > 0}
                    onClick={() =>
                      action({
                        id: row.id,
                        path: `/matching/opportunities/${row.id}/apply`,
                        body: { message: message.trim() },
                      })
                    }
                  >
                    Envoyer ma candidature
                  </Button>
                </div>
              ) : row.application_status === 'pending' && row.application_id ? (
                <Button
                  variant="secondary"
                  className="self-start max-sm:w-full"
                  disabled={busy}
                  onClick={() =>
                    action({ id: row.id, path: `/matching/applications/${row.application_id}/withdraw` })
                  }
                >
                  Retirer ma candidature
                </Button>
              ) : null}
              <ReportOpportunity requestId={row.id} />
            </div>
          </div>
        ) : null}
      </article>
    </li>
  )
}

function ReportOpportunity({ requestId }: { requestId: string }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const report = useMutation({
    mutationFn: () =>
      api(`/matching/opportunities/${requestId}/report`, { method: 'POST', body: { message: reason } }),
  })
  if (report.isSuccess)
    return (
      <p role="status" className="text-footnote text-label-2">
        Signalement transmis à la modération.
      </p>
    )
  return (
    <div className="flex max-w-2xl flex-col items-start gap-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="text-footnote text-label-2 hover:text-label min-h-11 hover:underline"
      >
        Signaler l’annonce
      </button>
      {open ? (
        <>
          <div className="w-full">
            <Textarea
              label="Motif du signalement"
              hint={`${MIN_MESSAGE} caractères au moins.`}
              minLength={MIN_MESSAGE}
              maxLength={2000}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
            />
          </div>
          {report.error ? <Alert>{errorMessage(report.error)}</Alert> : null}
          <Button
            variant="secondary"
            disabled={reason.trim().length < MIN_MESSAGE || report.isPending}
            onClick={() => report.mutate()}
          >
            Transmettre le signalement
          </Button>
        </>
      ) : null}
    </div>
  )
}

function InvitationHistory({ rows }: { rows: Invitation[] }) {
  const [all, setAll] = useState(false)
  if (!rows.length) return null
  return (
    <section aria-label="Invitations passées">
      <h2 className="text-title3 mb-2 font-semibold tracking-tight">Invitations passées</h2>
      <ul>
        {(all ? rows : rows.slice(0, 2)).map((row) => (
          <li
            key={row.id}
            className="border-separator flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t py-4 first:border-0"
          >
            <div className="min-w-0 wrap-anywhere">
              <h3 className="text-body font-semibold">{row.title}</h3>
              <p className="text-footnote text-label-2 mt-0.5">
                {row.city} · {INVITATION_LABELS[row.status] ?? 'Invitation clôturée'}
              </p>
            </div>
            {['accepted', 'legacy'].includes(row.status) ? (
              <Link className={buttonClass('secondary', 'sm')} to={`/demandes/${row.request_id}`}>
                Consulter le dossier
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      {rows.length > 2 ? (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="text-body text-accent min-h-11 font-medium hover:underline"
        >
          {all ? 'Réduire' : `Tout voir (${rows.length})`}
        </button>
      ) : null}
    </section>
  )
}

export function OpportunitiesPage() {
  const client = useQueryClient()
  const [params, update] = useUrlParams()
  const [opened, setOpened] = useState<string | null>(null)
  const [answered, setAnswered] = useState<string | null>(null)
  const [messages, setMessages] = useState<Record<string, string>>({})
  const q = params.get('q') ?? ''
  const search = useDebounced(q)
  const page = Math.max(1, Math.trunc(Number(params.get('page'))) || 1)
  // Changer d'onglet ramène à la première page.
  const base = new URLSearchParams(params)
  base.delete('page')
  const { items } = paramTabs(base, 'vue', VIEWS)
  const view = VIEWS.find(({ key }) => key === params.get('vue')) ?? VIEWS[0]
  const setQ = (value: string) =>
    update((next) => {
      next.delete('page')
      if (value) next.set('q', value)
      else next.delete('q')
    })
  const setPage = (value: number) =>
    update((next) => {
      if (value > 1) next.set('page', String(value))
      else next.delete('page')
    })

  const opportunities = useQuery({
    refetchInterval: 30000,
    queryKey: ['opportunities', view.key, search, page],
    queryFn: () =>
      api<Opportunity[]>('/matching/opportunities', { query: { view: view.key, q: search, page } }),
    // Pendant une recherche, la liste reste en place jusqu'aux nouveaux résultats.
    placeholderData: (previous, query) => (query?.queryKey[1] === view.key ? previous : undefined),
  })
  const invitations = useQuery({
    refetchInterval: 30000,
    queryKey: ['matching', 'invitations'],
    queryFn: () => api<Invitation[]>('/matching/invitations'),
  })
  const action = useMutation({
    mutationFn: ({ path, body, method = 'POST' }: Action) => api(path, { method, body }),
    onSuccess: async () => {
      await client.invalidateQueries()
    },
  })
  const errorFor = (id: string) =>
    action.error && action.variables.id === id ? <Alert>{errorMessage(action.error)}</Alert> : null

  const all = invitations.data ?? []
  const pending = all.filter((row) => row.status === 'pending')
  const accepted = all.find((row) => row.id === answered && row.status === 'accepted')
  const previous = all.filter((row) => row.status !== 'pending' && row !== accepted)
  const rows = opportunities.data
  const loadError = opportunities.error ?? invitations.error

  return (
    <div className="flex min-w-0 flex-col gap-10">
      <PageHeader
        title="Opportunités"
        description="Des clients cherchent un ingénieur. Leurs coordonnées s’affichent une fois la prise en charge confirmée."
      />
      {loadError ? <Alert>{errorMessage(loadError)}</Alert> : null}
      {accepted ? (
        <div role="status" className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
          <p className="text-title3 min-w-0 font-semibold tracking-tight wrap-anywhere">
            Vous prenez en charge « {accepted.title} ».
          </p>
          <Link className={buttonClass('primary')} to={`/demandes/${accepted.request_id}`}>
            Consulter le dossier
          </Link>
        </div>
      ) : null}
      {pending.length ? (
        <section aria-label="Invitations reçues" className="flex flex-col gap-8">
          <h2 className="text-body text-label-2">
            {pending.length > 1 ? `${pending.length} clients vous ont choisi` : 'Un client vous a choisi'}
          </h2>
          {pending.map((row) => (
            <PendingInvitation
              key={row.id}
              row={row}
              busy={action.isPending}
              error={errorFor(row.id)}
              onRespond={(decision) => {
                setAnswered(row.id)
                action.mutate({
                  id: row.id,
                  path: `/matching/invitations/${row.id}/respond`,
                  body: { decision },
                })
              }}
            />
          ))}
        </section>
      ) : null}
      <section aria-label="Annonces" className="flex flex-col gap-4">
        <TabNav label="Filtrer les annonces" items={items} />
        <Toolbar search={q} onSearch={setQ} placeholder="Rechercher une annonce par titre" />
        {opportunities.isPending ? (
          <p role="status" className="text-body text-label-2 py-8">
            Chargement des annonces…
          </p>
        ) : rows?.length ? (
          <ul>
            {rows.map((row) => (
              <OpportunityRow
                key={row.id}
                row={row}
                open={opened === row.id}
                onToggle={() => setOpened(opened === row.id ? null : row.id)}
                message={messages[row.id] ?? ''}
                onMessage={(value) => setMessages({ ...messages, [row.id]: value })}
                action={action.mutate}
                busy={action.isPending}
                error={errorFor(row.id)}
              />
            ))}
          </ul>
        ) : rows ? (
          <EmptyState
            title={page > 1 ? 'Aucune autre annonce.' : q ? 'Aucun titre ne correspond.' : view.empty}
            action={
              q ? (
                <Button variant="secondary" onClick={() => setQ('')}>
                  Effacer la recherche
                </Button>
              ) : undefined
            }
          />
        ) : null}
        {page > 1 || rows?.length === PAGE_SIZE ? (
          <nav aria-label="Pages" className="text-body flex items-center justify-center gap-4">
            <Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>
              Précédent
            </Button>
            <span>Page {page}</span>
            <Button
              size="sm"
              variant="secondary"
              disabled={rows?.length !== PAGE_SIZE}
              onClick={() => setPage(page + 1)}
            >
              Suivant
            </Button>
          </nav>
        ) : null}
      </section>
      <InvitationHistory rows={previous} />
    </div>
  )
}
