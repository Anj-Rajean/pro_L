import { ArrowRight, FileText, HardHat } from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'

import { Button, buttonClass } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Textarea } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { PageHeader, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
import { AVAILABILITY_LABELS, formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import {
  constructionLabel,
  DEMAND_STATUS,
  finishLabel,
  formatAr,
  formatNumber,
  QUOTE_STATUS,
  roofLabel,
  statusOf,
} from '../business/labels'
import { keys, useApiMutation, useDemand, useEngineers } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import type { DemandDetail, Person, Quote } from '../business/types'
import { StudySection } from './StudySection'
import { VisitSection } from './VisitSection'

const ASSIGNABLE = ['soumise', 'affectee', 'etude']

function personName(p: Person | null): string {
  return p ? `${p.first_name} ${p.last_name}` : '—'
}

function Facts({ demand }: { demand: DemandDetail }) {
  const rows: [string, string][] = [
    ['Adresse', `${demand.address}, ${demand.city}`],
    ['Région', demand.region ?? '—'],
    ['Surface du terrain', demand.land_area ? `${formatNumber(demand.land_area)} m²` : '—'],
    ['Budget envisagé', formatAr(demand.budget)],
    ['Début souhaité', demand.desired_start ? formatDate(demand.desired_start) : '—'],
    ['Surface habitable', `${formatNumber(demand.surface)} m²`],
    ['Niveaux et pièces', `${demand.levels} niveau(x), ${demand.rooms} pièces`],
    ['Construction', constructionLabel(demand.construction_type)],
    ['Toiture', roofLabel(demand.roof_type)],
    ['Finition', finishLabel(demand.finish_level)],
    ['Client', `${personName(demand.client)} · ${demand.client.email}`],
    ['Ingénieur responsable', personName(demand.engineer)],
  ]
  return (
    <SettingsSection padded title="Détails">
      <div className="flex flex-col gap-5">
        <p className="text-body whitespace-pre-line">{demand.description}</p>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {rows.map(([label, value]) => (
            <div key={label}>
              <dt className="text-footnote text-label-2">{label}</dt>
              <dd className="text-body">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </SettingsSection>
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
  if (!demand.quotes.length && !canCreate) return null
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

function Timeline({ demand }: { demand: DemandDetail }) {
  return (
    <SettingsSection padded title="Historique">
      <ol className="flex flex-col gap-4">
        {demand.events.map((e) => (
          <li key={e.id} className="border-accent/40 border-l-2 pl-4">
            <p className="text-body font-semibold">{statusOf(DEMAND_STATUS, e.to_status).label}</p>
            {e.note ? <p className="text-body text-label-2">{e.note}</p> : null}
            <p className="text-footnote text-label-3">
              {formatDateTime(e.created_at)}
              {e.actor_name ? ` · ${e.actor_name}` : ''}
            </p>
          </li>
        ))}
      </ol>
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
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        eyebrow={demand.reference}
        title={demand.title}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge map={DEMAND_STATUS} status={demand.status} />
            <span>Déposée le {formatDate(demand.created_at)}</span>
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
      {can('demands.assign') && ASSIGNABLE.includes(demand.status) ? <AssignSection demand={demand} /> : null}
      <Facts demand={demand} />
      <VisitSection key={demand.visit_planned_at ?? 'none'} demand={demand} editable={studyEditable} />
      <StudySection key={demand.study?.updated_at ?? 'new'} demand={demand} editable={studyEditable} />
      <QuotesSection demand={demand} canCreate={canQuote} />
      <Timeline demand={demand} />
      <CancelDialog demand={demand} open={cancelOpen} onClose={() => setCancelOpen(false)} />
    </div>
  )
}
