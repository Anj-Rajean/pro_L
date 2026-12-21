import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgeCheck, BriefcaseBusiness, MapPin } from 'lucide-react'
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

export function ModeCards({
  value,
  onChange,
}: {
  value: MatchingMode
  onChange: (mode: MatchingMode) => void
}) {
  return (
    <div className="grid gap-4 md:grid-cols-3" role="group" aria-label="Mode de mise en relation">
      {MODES.map((mode) => (
        <button
          key={mode.value}
          type="button"
          aria-pressed={value === mode.value}
          onClick={() => onChange(mode.value)}
          className={`rounded-xl border p-5 text-left ${value === mode.value ? 'border-accent bg-accent/5' : 'border-border'}`}
        >
          <span aria-hidden="true">{mode.icon} </span>
          <strong>{mode.title}</strong>
          <p className="mt-3">{mode.description}</p>
          <p className="mt-3 text-sm">{mode.next}</p>
          {value === mode.value ? <span className="font-semibold">Sélectionné</span> : null}
        </button>
      ))}
    </div>
  )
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

export function MatchingSection({ requestId, mode }: { requestId: string; mode: MatchingMode }) {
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
      description="Vous choisissez votre ingénieur. Il confirme ensuite sa prise en charge avant toute visite."
    >
      {action.error || history.error || engineers.error || applications.error ? (
        <Alert>{errorMessage(action.error ?? history.error ?? engineers.error ?? applications.error)}</Alert>
      ) : null}
      <ModeCards value={selectedMode} onChange={setSelectedMode} />
      {selectedMode !== mode ? (
        <Button
          loading={action.isPending}
          onClick={() =>
            action.mutate({ path: `/demands/${requestId}/change-mode`, body: { mode: selectedMode } })
          }
        >
          Confirmer le changement de mode
        </Button>
      ) : null}
      {pending ? (
        <div className="my-4">
          <MatchingConversation requestId={requestId} engineerId={pending.engineer_id} />
          <p>
            Une invitation attend la réponse de l’ingénieur. Les candidatures sont suspendues pendant cette
            attente.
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
      <div className="my-4 grid gap-4 md:grid-cols-2">
        {engineers.data?.map((engineer) => (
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
        {applications.data?.map((application) => (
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
          Aucun ingénieur disponible. Vous pouvez réessayer ultérieurement, publier votre demande ou contacter
          l’administration.
        </p>
      ) : null}
      {mode === 'open' && applications.data?.length === 0 ? (
        <p>Vous n’avez pas encore reçu de candidature.</p>
      ) : null}
      {history.data?.length ? (
        <ul>
          {history.data.map((row) => (
            <li key={row.id}>{INVITATION_LABELS[row.status] ?? row.status}</li>
          ))}
        </ul>
      ) : null}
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
