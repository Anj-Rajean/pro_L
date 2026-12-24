import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BadgeCheck,
  BriefcaseBusiness,
  MapPin,
  Check,
  Inbox,
  UserRoundSearch,
  Compass,
  RefreshCw,
} from 'lucide-react'
import { useState } from 'react'

import { MatchingConversation } from './MatchingConversation'
import { Avatar } from '@/components/ui/Avatar'
import { Input } from '@/components/ui/Input'
import { Button } from '@/components/ui/Button'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { AVAILABILITY_LABELS } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import {
  MODES,
  INVITATION_LABELS,
  type MatchingMode,
  type PublicEngineer,
  type Invitation,
  type Application,
} from './matchingTypes'

const modeIcons = { direct: UserRoundSearch, open: Inbox, assisted: Compass }

export function ModeCards({
  value,
  onChange,
  disabled = false,
}: {
  value: MatchingMode
  onChange: (mode: MatchingMode) => void
  disabled?: boolean
}) {
  return (
    <div className="@container">
      <div className="grid gap-3 @2xl:grid-cols-3" role="group" aria-label="Mode de mise en relation">
        {MODES.map((mode) => {
          const Icon = modeIcons[mode.value]
          const selected = value === mode.value
          return (
            <button
              key={mode.value}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onChange(mode.value)}
              className={`focus-visible:outline-accent relative flex items-start gap-3 rounded-2xl border p-4 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 @2xl:flex-col ${selected ? 'border-accent bg-accent-soft' : 'border-separator hover:bg-fill'}`}
            >
              <span
                className={`grid size-9 shrink-0 place-items-center rounded-xl ${selected ? 'bg-accent text-on-accent' : 'bg-fill text-label-2'}`}
              >
                <Icon className="size-5" aria-hidden="true" />
              </span>
              <span className="grid gap-1.5 pr-7 @2xl:pr-0">
                <span className="leading-snug font-semibold text-pretty">{mode.title}</span>
                <span className="text-label-2 text-sm leading-5">{mode.description}</span>
              </span>
              <span
                aria-hidden="true"
                className={`absolute top-4 right-4 grid size-5 place-items-center rounded-full border ${selected ? 'bg-accent border-accent text-on-accent' : 'border-label-3'}`}
              >
                {selected && <Check className="size-3.5" strokeWidth={3} />}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

const publicationLabels: Record<string, string> = {
  published: 'Annonce publiée',
  review: 'En attente de modération',
  rejected: 'Annonce retirée par la modération',
  paused: 'Candidatures suspendues',
  private: 'Annonce privée',
}

export function EngineerCard({
  engineer,
  children,
  selected = false,
}: {
  engineer: PublicEngineer
  children?: React.ReactNode
  selected?: boolean
}) {
  const names = engineer.name.trim().split(/\s+/)
  return (
    <article
      className={`bg-surface flex min-w-0 flex-col gap-4 rounded-2xl border p-5 text-sm [overflow-wrap:anywhere] shadow-sm ${selected ? 'border-accent ring-accent-soft ring-2' : 'border-separator'}`}
    >
      <header className="flex items-center gap-3">
        <Avatar
          firstName={names[0] ?? ''}
          lastName={names.length > 1 ? (names.at(-1) ?? '') : ''}
          className="size-12"
        />
        <div className="min-w-0">
          <h3 className="text-headline font-semibold">
            {engineer.name} · {engineer.verified ? 'Vérifié' : 'Vérification en attente'}
            {engineer.verified && (
              <BadgeCheck className="text-accent ml-1 inline size-4" aria-hidden="true" />
            )}
          </h3>
          <p className="text-label-2 mt-1">
            {engineer.specialization ?? 'Spécialité non précisée'} ·{' '}
            {engineer.qualification ?? 'Qualification non précisée'}
          </p>
        </div>
      </header>
      <div className="flex flex-wrap gap-x-5 gap-y-2">
        <p className="flex items-center gap-2">
          <MapPin aria-hidden="true" className="text-accent size-4 shrink-0" />
          {engineer.region ?? 'Zone non précisée'}
        </p>
        <p className="flex items-center gap-2">
          <BriefcaseBusiness aria-hidden="true" className="text-accent size-4 shrink-0" />
          {engineer.years_experience} {engineer.years_experience > 1 ? 'ans' : 'an'} d’expérience
        </p>
      </div>
      <div className="bg-fill text-footnote flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2">
        <span
          className={engineer.availability === 'available' ? 'text-accent font-semibold' : 'text-label-2'}
        >
          {AVAILABILITY_LABELS[engineer.availability] ?? 'Disponibilité non précisée'}
        </span>
        <span className="text-label-2 tabular-nums">
          Demandes en cours · {engineer.open_requests} / {engineer.capacity}
        </span>
      </div>
      {engineer.bio ? <p className="text-label-2 leading-6">{engineer.bio}</p> : null}
      {engineer.score !== null ? (
        <p>
          Compatibilité : {engineer.score.toFixed(0)}/100. Critères disponibles :{' '}
          {Object.keys(engineer.criteria)
            .map(
              (key) =>
                ({
                  experience: 'expérience',
                  availability: 'disponibilité',
                  workload: 'charge',
                  proximity: 'région',
                })[key] ?? key,
            )
            .join(', ')}
          . Les évaluations et compétences techniques non structurées sont exclues du calcul.
        </p>
      ) : null}
      <div className="mt-auto grid min-w-0 gap-3">{children}</div>
    </article>
  )
}

export function MatchingSection({
  requestId,
  mode,
  publicationStatus,
}: {
  requestId: string
  mode: MatchingMode
  publicationStatus?: string
}) {
  const client = useQueryClient()
  const [search, setSearch] = useState('')
  const [selectedMode, setSelectedMode] = useState(mode)
  const history = useQuery({
    queryKey: ['matching', requestId, 'invitations'],
    queryFn: () => api<Invitation[]>(`/demands/${requestId}/invitations`),
  })
  const engineers = useQuery({
    queryKey: ['matching', requestId, mode, search],
    enabled: mode !== 'open',
    queryFn: () =>
      api<PublicEngineer[]>(
        mode === 'assisted'
          ? `/demands/${requestId}/recommendations`
          : `/matching/engineers?q=${encodeURIComponent(search)}`,
      ),
  })
  const applications = useQuery({
    queryKey: ['matching', requestId, 'applications'],
    enabled: mode === 'open',
    refetchInterval: publicationStatus === 'published' ? 30000 : false,
    queryFn: () => api<Application[]>(`/demands/${requestId}/applications`),
  })
  const action = useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) => api(path, { method: 'POST', body }),
    onSuccess: async () => {
      await client.invalidateQueries()
    },
  })
  const pending = history.data?.find((row) => row.status === 'pending')
  return (
    <SettingsSection
      padded
      title="Mise en relation"
      description="Choisissez comment trouver votre ingénieur. Il devra confirmer votre invitation avant la visite."
    >
      {action.error || history.error || engineers.error || applications.error ? (
        <Alert>{errorMessage(action.error ?? history.error ?? engineers.error ?? applications.error)}</Alert>
      ) : null}
      <ModeCards value={selectedMode} onChange={setSelectedMode} disabled={action.isPending} />
      {selectedMode !== mode ? (
        <div className="mt-5 grid gap-4" role="status">
          <p className="text-label-2 text-sm">
            {selectedMode === 'open'
              ? 'Votre demande sera publiée après validation si une modération est requise.'
              : 'Confirmez pour afficher les ingénieurs disponibles.'}
            {mode === 'open' && ' Votre annonce sera retirée et les candidatures en cours seront refusées.'}
            {pending && ' Votre invitation en attente sera annulée.'}
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              variant="secondary"
              disabled={action.isPending}
              onClick={() => {
                action.reset()
                setSelectedMode(mode)
              }}
            >
              Annuler
            </Button>
            <Button
              loading={action.isPending}
              onClick={() =>
                action.mutate({ path: `/demands/${requestId}/change-mode`, body: { mode: selectedMode } })
              }
            >
              {selectedMode === 'open' ? 'Confirmer la publication' : 'Confirmer le changement'}
            </Button>
          </div>
        </div>
      ) : (
        <div className="border-separator mt-5 border-t pt-5">
          {mode === 'open' && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3" aria-live="polite">
                <h3 className="font-semibold">
                  Candidatures reçues{applications.data && ` (${applications.data.length})`}
                </h3>
                {publicationStatus && (
                  <span
                    className={`text-footnote rounded-full px-3 py-1 font-medium ${publicationStatus === 'published' ? 'bg-success-soft text-success' : 'bg-fill text-label-2'}`}
                  >
                    {publicationLabels[publicationStatus] ?? 'Publication à vérifier'}
                  </span>
                )}
              </div>
              <Button
                size="sm"
                variant="plain"
                loading={applications.isFetching}
                icon={<RefreshCw className="size-4" aria-hidden="true" />}
                onClick={() => void applications.refetch()}
              >
                Actualiser
              </Button>
            </div>
          )}
          {pending ? (
            <div className="my-4">
              <MatchingConversation requestId={requestId} engineerId={pending.engineer_id} />
              <p>
                Une invitation attend la réponse de l’ingénieur. Les candidatures sont suspendues pendant
                cette attente.
              </p>
              <Button
                variant="secondary"
                loading={action.isPending}
                onClick={() =>
                  action.mutate({
                    path: `/matching/invitations/${pending.id}/respond`,
                    body: { decision: 'cancel' },
                  })
                }
              >
                Annuler l’invitation
              </Button>
            </div>
          ) : null}
          {mode === 'direct' ? (
            <Input
              label="Rechercher un ingénieur"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          ) : null}
          <div className="my-4 grid gap-4 empty:hidden md:grid-cols-2">
            {mode !== 'open' &&
              engineers.data?.map((engineer) => (
                <EngineerCard key={engineer.id} engineer={engineer}>
                  <Button
                    disabled={!!pending || action.isPending}
                    onClick={() =>
                      action.mutate({
                        path: `/demands/${requestId}/invitations`,
                        body: { engineer_id: engineer.id },
                      })
                    }
                  >
                    Inviter cet ingénieur
                  </Button>
                </EngineerCard>
              ))}
            {mode === 'open' &&
              applications.data?.map((application) => (
                <EngineerCard key={application.id} engineer={application.engineer}>
                  <p>{application.message}</p>
                  <MatchingConversation requestId={requestId} engineerId={application.engineer.id} />
                  <p>
                    {application.status === 'pending'
                      ? 'Candidature en attente'
                      : application.status === 'selected'
                        ? 'Sélection provisoire'
                        : 'Candidature clôturée'}
                  </p>
                  {application.status === 'pending' ? (
                    <div className="flex flex-wrap gap-2">
                      <Button
                        disabled={!!pending || action.isPending}
                        onClick={() =>
                          action.mutate({
                            path: `/demands/${requestId}/invitations`,
                            body: { engineer_id: application.engineer.id },
                          })
                        }
                      >
                        Sélectionner et inviter
                      </Button>
                      <Button
                        variant="secondary"
                        disabled={action.isPending}
                        onClick={() =>
                          action.mutate({ path: `/matching/applications/${application.id}/reject`, body: {} })
                        }
                      >
                        Refuser
                      </Button>
                    </div>
                  ) : null}
                </EngineerCard>
              ))}
          </div>
          {!engineers.isPending && engineers.data?.length === 0 ? (
            <p>
              Aucun ingénieur disponible. Vous pouvez réessayer ultérieurement, publier votre demande ou
              contacter l’administration.
            </p>
          ) : null}
          {mode === 'open' && applications.data?.length === 0 ? (
            <div className="bg-fill mt-4 flex flex-col items-center rounded-2xl px-4 py-7 text-center">
              <Inbox aria-hidden="true" className="text-label-2 mb-3 size-7" />
              <p className="font-medium">Vous n’avez pas encore reçu de candidature.</p>
              {publicationStatus === 'published' && (
                <p className="text-label-2 mt-1 text-sm">
                  Les ingénieurs peuvent postuler. La liste se met à jour toutes les 30 secondes.
                </p>
              )}
              {publicationStatus === 'review' && (
                <p className="text-label-2 mt-1 text-sm">
                  Les ingénieurs pourront postuler dès la validation de votre annonce.
                </p>
              )}
            </div>
          ) : null}
          {history.data?.length ? (
            <details className="text-label-2 mt-4 text-sm">
              <summary className="cursor-pointer font-medium">
                Historique des invitations ({history.data.length})
              </summary>
              <ul className="mt-2">
                {history.data.map((row) => (
                  <li key={row.id}>{INVITATION_LABELS[row.status] ?? row.status}</li>
                ))}
              </ul>
            </details>
          ) : null}
        </div>
      )}
    </SettingsSection>
  )
}

export function AdminRecommendation({ requestId }: { requestId: string }) {
  const client = useQueryClient()
  const [engineerId, setEngineerId] = useState('')
  const engineers = useQuery({
    queryKey: ['matching', 'admin-directory'],
    queryFn: () => api<PublicEngineer[]>('/matching/engineers'),
  })
  const recommend = useMutation({
    mutationFn: () =>
      api(`/demands/${requestId}/assign`, { method: 'POST', body: { engineer_id: engineerId } }),
    onSuccess: async () => {
      await client.invalidateQueries()
    },
  })
  return (
    <SettingsSection
      padded
      title="Proposer un ingénieur"
      description="Le client décidera de l’inviter. L’ingénieur devra ensuite confirmer la prise en charge."
    >
      {engineers.error || recommend.error ? (
        <Alert>{errorMessage(engineers.error ?? recommend.error)}</Alert>
      ) : null}
      <label>
        Ingénieur
        <select
          aria-label="Ingénieur"
          value={engineerId}
          onChange={(event) => setEngineerId(event.target.value)}
        >
          <option value="">Choisir un professionnel</option>
          {engineers.data?.map((row) => (
            <option key={row.id} value={row.id}>
              {row.name}
            </option>
          ))}
        </select>
      </label>
      <Button disabled={!engineerId || recommend.isPending} onClick={() => recommend.mutate()}>
        Proposer au client
      </Button>
      {recommend.isSuccess ? (
        <p>Proposition transmise au client. Aucune prise en charge n’est encore confirmée.</p>
      ) : null}
    </SettingsSection>
  )
}
