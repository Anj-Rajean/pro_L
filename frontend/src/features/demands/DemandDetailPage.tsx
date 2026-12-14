import { ArrowRight, FileText, HardHat } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { Breadcrumb } from '@/components/ui/Breadcrumb'
import { Button, buttonClass } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { FactList } from '@/components/ui/FactList'
import { Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { PageHeader, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { paramTabs } from '@/components/ui/paramTabs'
import { TabNav } from '@/components/ui/TabNav'
import { Timeline } from '@/components/ui/Timeline'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
import { AVAILABILITY_LABELS, formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'
import { HouseIllustration, specOf } from '@/components/house-illustration'

import { ConstructionStepper } from '../business/ConstructionStepper'
import { journeyOf } from '../business/journey'
import {
  constructionLabel,
  DEMAND_STATUS,
  finishLabel,
  formatAr,
  formatNumber,
  levelsLabel,
  QUOTE_STATUS,
  roofLabel,
  statusOf,
} from '../business/labels'
import { keys, useApiMutation, useDemand, useEngineers } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import type { DemandDetail, Person, Quote } from '../business/types'
import { StudySection } from './StudySection'
import { VisitHighlights, VisitSection } from './VisitSection'

const ASSIGNABLE = ['soumise', 'affectee', 'etude']

function personName(p: Person | null): string {
  return p ? `${p.first_name} ${p.last_name}` : '—'
}

const houseFacts = (demand: DemandDetail): [string, string][] => [
  ['Surface habitable', `${formatNumber(demand.surface)} m²`],
  ['Niveaux', levelsLabel(demand.levels)],
  ['Pièces', String(demand.rooms)],
  ['Structure', constructionLabel(demand.construction_type)],
  ['Toiture', roofLabel(demand.roof_type)],
  ['Finition', finishLabel(demand.finish_level)],
  ['Surface du terrain', demand.land_area ? `${formatNumber(demand.land_area)} m²` : 'Non précisée'],
  ['Adresse', `${demand.address}, ${demand.city}`],
  ['Région', demand.region ?? 'Non précisée'],
]

const PROGRESS_TEXT: Record<string, string> = {
  soumise: 'Votre demande attend un ingénieur responsable.',
  affectee: 'L’ingénieur va fixer la visite du terrain.',
  etude: 'L’étude technique est en cours.',
  faisable: 'Projet faisable : l’ingénieur prépare le devis.',
  devis: 'L’ingénieur a transmis un devis.',
}

function Summary({ demand, isClient }: { demand: DemandDetail; isClient: boolean }) {
  const { user } = useAuth()
  const pending = demand.quotes.find((q) => q.status === 'envoye' && !q.is_expired)
  const facts: [string, ReactNode][] = [
    isClient
      ? ['Déposée le', formatDateTime(demand.created_at)]
      : ['Client', `${personName(demand.client)} · ${demand.client.email}`],
    ...(user?.role_kind !== 'ENGINEER'
      ? [
          [
            'Ingénieur responsable',
            demand.engineer ? personName(demand.engineer) : 'En attente d’affectation',
          ] as [string, ReactNode],
        ]
      : []),
    ['Budget envisagé', formatAr(demand.budget)],
    ['Début souhaité', demand.desired_start ? formatDate(demand.desired_start) : 'Non précisé'],
    ['Dernière mise à jour', formatDateTime(demand.updated_at)],
  ]
  if (demand.simulation_id)
    facts.push([
      'Simulation d’origine',
      <Link
        key="simulation"
        to={`/simulations/${demand.simulation_id}`}
        className="text-accent font-semibold hover:underline"
      >
        Voir la simulation
      </Link>,
    ])
  const next = pending && isClient ? null : isClient ? PROGRESS_TEXT[demand.status] : null
  return (
    <>
      <SettingsSection padded title="Avancement du dossier">
        <div className="flex flex-col gap-5">
          <ConstructionStepper
            label={`Parcours de ${demand.title}`}
            steps={journeyOf(
              demand,
              demand.simulation_id !== null,
              demand.project_id ? { status: 'en_cours' } : undefined,
            )}
          />
          {next ? <p className="text-body text-label-2">{next}</p> : null}
          {pending && isClient ? (
            <div className="rounded-control bg-warning-soft flex flex-wrap items-center justify-between gap-3 p-4">
              <p className="text-body font-semibold">Un devis attend votre réponse.</p>
              <Link to={`/devis/${pending.id}`} className={buttonClass('primary', 'sm')}>
                Examiner le devis
              </Link>
            </div>
          ) : null}
        </div>
      </SettingsSection>
      <SettingsSection padded title="Projet">
        <div className="flex flex-col gap-5">
          <p className="text-body whitespace-pre-line">{demand.description}</p>
          <FactList facts={facts} />
        </div>
      </SettingsSection>
    </>
  )
}

function AssignSection({ demand }: { demand: DemandDetail }) {
  const engineers = useEngineers(true)
  const { notify } = useToast()
  const [choice, setChoice] = useState(demand.engineer?.id ?? '')
  const assign = useApiMutation<DemandDetail, string>(
    (engineer_id) => ({ path: `/demands/${demand.id}/assign`, method: 'POST', body: { engineer_id } }),
    { setData: (d) => keys.demand(d.id), invalidate: [keys.demandLists, keys.engineers] },
  )
  const options = (engineers.data ?? []).map((e) => ({
    value: e.id,
    label: `${e.first_name} ${e.last_name} — ${e.specialization ?? 'Généraliste'} · ${
      AVAILABILITY_LABELS[e.availability ?? 'available'] ?? ''
    } · ${e.open_requests} demande(s) en cours`,
  }))
  return (
    <SettingsSection
      padded
      title={demand.engineer ? 'Réaffecter la demande' : 'Affecter un ingénieur'}
      description="L’ingénieur responsable réalise l’étude technique et établit le devis."
    >
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Select
            label="Ingénieur"
            options={options}
            placeholder={engineers.isPending ? 'Chargement…' : 'Choisir un ingénieur'}
            value={choice}
            onChange={(e) => setChoice(e.target.value)}
          />
        </div>
        <Button
          disabled={!choice || choice === demand.engineer?.id}
          loading={assign.isPending}
          onClick={() => {
            assign.mutate(choice, {
              onSuccess: () => notify('Ingénieur affecté. Il est notifié par email.'),
              onError: (e) => notify(errorMessage(e), 'error'),
            })
          }}
        >
          Affecter
        </Button>
      </div>
    </SettingsSection>
  )
}

function QuotesSection({ demand, canCreate }: { demand: DemandDetail; canCreate: boolean }) {
  const navigate = useNavigate()
  const { notify } = useToast()
  const create = useApiMutation<Quote>(
    () => ({ path: `/demands/${demand.id}/quotes`, method: 'POST', body: { copy_previous: true } }),
    { invalidate: [keys.demand(demand.id), keys.quotesAll] },
  )
  const pending = demand.quotes.some(
    (q) => q.status === 'brouillon' || (q.status === 'envoye' && !q.is_expired),
  )
  return (
    <SettingsSection padded title="Devis" description="Une seule version peut être acceptée.">
      <div className="flex flex-col gap-4">
        {demand.quotes.length ? (
          <ul className="divide-separator flex flex-col divide-y">
            {demand.quotes.map((q) => (
              <li key={q.id}>
                <Link
                  to={`/devis/${q.id}`}
                  className="hover:bg-fill/60 rounded-control flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-2 py-3"
                >
                  <span className="flex items-center gap-3">
                    <FileText className="text-label-2 size-4 shrink-0" aria-hidden="true" />
                    <span className="font-semibold">Version {q.version}</span>
                    <StatusBadge map={QUOTE_STATUS} status={q.is_expired ? 'expire' : q.status} />
                  </span>
                  <span className="flex items-center gap-2 whitespace-nowrap tabular-nums">
                    {formatAr(q.total)}
                    <ArrowRight className="text-label-3 size-4" aria-hidden="true" />
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body text-label-2">Aucun devis pour le moment.</p>
        )}
        {canCreate ? (
          <div>
            <Button
              disabled={pending}
              loading={create.isPending}
              onClick={() => {
                create.mutate(undefined, {
                  onSuccess: (q) => void navigate(`/devis/${q.id}`),
                  onError: (e) => notify(errorMessage(e), 'error'),
                })
              }}
            >
              {demand.quotes.length ? 'Nouvelle version du devis' : 'Établir le devis'}
            </Button>
            {pending ? (
              <p className="text-footnote text-label-2 mt-2">
                Un devis est en préparation ou attend la réponse du client.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </SettingsSection>
  )
}

function CancelDialog({
  demand,
  open,
  onClose,
}: {
  demand: DemandDetail
  open: boolean
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { notify } = useToast()
  const cancel = useApiMutation<DemandDetail, string>(
    (value) => ({ path: `/demands/${demand.id}/cancel`, method: 'POST', body: { reason: value } }),
    { setData: (d) => keys.demand(d.id), invalidate: [keys.demandLists] },
  )
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Annuler la demande ?"
      description="Cette action est définitive. Les personnes concernées sont prévenues."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Retour
          </Button>
          <Button
            variant="destructive"
            loading={cancel.isPending}
            onClick={() => {
              if (!reason.trim()) {
                setError('Indiquez le motif de l’annulation.')
                return
              }
              cancel.mutate(reason.trim(), {
                onSuccess: () => {
                  notify('Demande annulée.')
                  onClose()
                },
                onError: (e) => setError(errorMessage(e)),
              })
            }}
          >
            Annuler la demande
          </Button>
        </>
      }
    >
      <Textarea
        label="Motif"
        required
        rows={3}
        maxLength={500}
        value={reason}
        error={error ?? undefined}
        onChange={(e) => setReason(e.target.value)}
      />
    </Dialog>
  )
}

export function DemandDetailPage() {
  const { id = '' } = useParams()
  const { user, can } = useAuth()
  const [params] = useSearchParams()
  const query = useDemand(id)
  const [cancelOpen, setCancelOpen] = useState(false)
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const demand = query.data
  const isAssignedEngineer = demand.engineer?.id === user?.id
  const studyEditable =
    isAssignedEngineer && can('studies.manage') && ['affectee', 'etude'].includes(demand.status)
  const canQuote =
    isAssignedEngineer && can('quotes.manage_assigned') && ['faisable', 'devis'].includes(demand.status)
  const isClient = demand.client.id === user?.id
  const { active, items } = paramTabs(params, 'onglet', [
    { key: 'resume', label: 'Résumé' },
    { key: 'caracteristiques', label: 'Caractéristiques' },
    { key: 'visite', label: 'Visite' },
    ...(demand.study_available ? [{ key: 'etude', label: 'Étude' }] : []),
    { key: 'devis', label: 'Devis', count: demand.quotes.length },
    { key: 'historique', label: 'Historique' },
  ])
  return (
    <div className="flex flex-col gap-6">
      <Breadcrumb
        items={[
          ...(isClient ? [{ label: 'Mon espace', to: '/espace' }] : []),
          { label: 'Demandes', to: '/demandes' },
          { label: demand.reference },
        ]}
      />
      <PageHeader
        title={demand.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge map={DEMAND_STATUS} status={demand.status} />
            <span>{demand.city}</span>
            <span>Déposée le {formatDateTime(demand.created_at)}</span>
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {demand.can_edit ? (
              <Link to={`/demandes/${demand.id}/modifier`} className={buttonClass('secondary')}>
                Modifier
              </Link>
            ) : null}
            {demand.can_cancel ? (
              <Button variant="destructive-plain" onClick={() => setCancelOpen(true)}>
                Annuler la demande
              </Button>
            ) : null}
          </div>
        }
      />
      {demand.status === 'annulee' && demand.cancel_reason ? (
        <Alert tone="warning" title="Demande annulée">
          {demand.cancel_reason}
        </Alert>
      ) : null}
      {demand.project_id ? (
        <Link
          to={`/projets/${demand.project_id}`}
          className="rounded-card bg-success-soft text-success flex items-center justify-between gap-3 p-4 font-semibold"
        >
          <span className="flex items-center gap-2">
            <HardHat className="size-5" aria-hidden="true" />
            Devis accepté : le projet de construction est créé.
          </span>
          <ArrowRight className="size-5" aria-hidden="true" />
        </Link>
      ) : null}
      <VisitHighlights demand={demand} />
      {!demand.study_available && isAssignedEngineer ? (
        <Alert tone="info">
          L’étude technique sera accessible après l’heure du rendez-vous. La date sera reprise
          automatiquement.
        </Alert>
      ) : null}
      <TabNav label="Détail de la demande" items={items} />
      {active === 'resume' ? (
        <>
          {can('demands.assign') && ASSIGNABLE.includes(demand.status) ? (
            <AssignSection demand={demand} />
          ) : null}
          <Summary demand={demand} isClient={isClient} />
        </>
      ) : active === 'caracteristiques' ? (
        <SettingsSection
          padded
          title="Maison et terrain"
          description="Caractéristiques enregistrées avec la demande, indépendantes de la simulation d’origine."
        >
          <div className="grid gap-6 md:grid-cols-[1fr_20rem] md:items-start">
            <FactList facts={houseFacts(demand)} />
            <HouseIllustration
              {...specOf(demand)}
              size="large"
              note
              className="bg-surface-2 h-64 rounded-xl p-2"
            />
          </div>
        </SettingsSection>
      ) : active === 'visite' ? (
        <VisitSection demand={demand} editable={studyEditable} />
      ) : active === 'etude' ? (
        <StudySection key={demand.study?.updated_at ?? 'new'} demand={demand} editable={studyEditable} />
      ) : active === 'devis' ? (
        <QuotesSection demand={demand} canCreate={canQuote} />
      ) : (
        <SettingsSection padded title="Historique">
          <Timeline
            items={demand.events.map((e) => ({
              id: e.id,
              title: statusOf(DEMAND_STATUS, e.to_status).label,
              detail: e.note,
              author: e.actor_name,
              at: e.created_at,
            }))}
          />
        </SettingsSection>
      )}
      <CancelDialog demand={demand} open={cancelOpen} onClose={() => setCancelOpen(false)} />
    </div>
  )
}
