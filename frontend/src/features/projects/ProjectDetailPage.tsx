import { zodResolver } from '@hookform/resolvers/zod'
import { ArrowLeft } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useParams } from 'react-router'
import { z } from 'zod'

import { Button, buttonClass } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { Dialog } from '@/components/ui/Dialog'
import { Input, Textarea } from '@/components/ui/Input'
import { Card, PageHeader, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { formatDate, formatDateTime } from '@/lib/format'
import { applyApiErrors, errorMessage } from '@/lib/forms'

import { formatAr, formatPercent, PROJECT_STATUS } from '../business/labels'
import { useProject } from '../business/queries'
import { ProgressBar, StatusBadge } from '../business/StatusBadge'
import type { ProjectDetail } from '../business/types'
import { CriticalPathSection } from './CriticalPathSection'
import { MaterialsSection } from './MaterialsSection'
import { PhotosSection } from './PhotosSection'
import { PlanningSection } from './PlanningSection'
import { PredictionsSection } from './PredictionsSection'
import { useProjectAction } from './useProjectAction'

const settingsSchema = z
  .object({
    name: z.string().trim().min(1, 'Ce champ est obligatoire.').max(120, '120 caractères au maximum.'),
    start_date: z.string(),
    planned_end_date: z.string(),
  })
  .refine((v) => !v.start_date || !v.planned_end_date || v.planned_end_date >= v.start_date, {
    path: ['planned_end_date'],
    error: 'La fin prévue précède le début.',
  })
type SettingsForm = z.infer<typeof settingsSchema>

function SettingsCard({ project }: { project: ProjectDetail }) {
  const { notify } = useToast()
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, setError, formState, reset } = useForm<SettingsForm>({
    resolver: zodResolver(settingsSchema),
    defaultValues: {
      name: project.name,
      start_date: project.start_date ?? '',
      planned_end_date: project.planned_end_date ?? '',
    },
  })
  const save = useProjectAction<Record<string, unknown>>(project.id, (body) => ({
    path: `/projects/${project.id}`,
    method: 'PUT',
    body,
  }))
  const submit = handleSubmit(async (v) => {
    setGeneral(null)
    try {
      const saved = await save.mutateAsync({
        name: v.name,
        start_date: v.start_date || null,
        planned_end_date: v.planned_end_date || null,
      })
      reset({
        name: saved.name,
        start_date: saved.start_date ?? '',
        planned_end_date: saved.planned_end_date ?? '',
      })
      notify('Projet enregistré.')
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['name', 'start_date', 'planned_end_date']))
    }
  })
  return (
    <SettingsSection padded title="Paramètres du projet">
      <form onSubmit={(e) => void submit(e)} noValidate className="flex flex-col gap-4">
        {general ? <Alert>{general}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <Input label="Nom" required error={formState.errors.name?.message} {...register('name')} />
          <Input
            label="Début des travaux"
            type="date"
            disabled={project.status !== 'planifie'}
            hint={project.status !== 'planifie' ? 'Fixée au démarrage des travaux.' : undefined}
            error={formState.errors.start_date?.message}
            {...register('start_date')}
          />
          <Input
            label="Fin prévue"
            type="date"
            error={formState.errors.planned_end_date?.message}
            {...register('planned_end_date')}
          />
        </div>
        <div>
          <Button type="submit" variant="secondary" disabled={!formState.isDirty} loading={save.isPending}>
            Enregistrer
          </Button>
        </div>
      </form>
    </SettingsSection>
  )
}

type Transition = 'demarrer' | 'suspendre' | 'reprendre' | 'terminer' | 'rouvrir'
const TRANSITIONS: Record<string, { action: Transition; label: string; confirm: string }[]> = {
  planifie: [
    {
      action: 'demarrer',
      label: 'Démarrer les travaux',
      confirm: 'Le client est prévenu du démarrage. La date de début ne pourra plus changer.',
    },
  ],
  en_cours: [
    {
      action: 'suspendre',
      label: 'Suspendre',
      confirm: 'La saisie d’avancement sera bloquée jusqu’à la reprise.',
    },
    {
      action: 'terminer',
      label: 'Déclarer les travaux achevés',
      confirm: 'Toutes les tâches doivent être à 100 %. Le client sera invité à valider la réception.',
    },
  ],
  suspendu: [
    { action: 'reprendre', label: 'Reprendre les travaux', confirm: 'Le client est prévenu de la reprise.' },
  ],
  termine: [
    {
      action: 'rouvrir',
      label: 'Rouvrir les travaux',
      confirm: 'Le projet redevient modifiable. Le client est prévenu que des travaux restent à faire.',
    },
  ],
}

function TransitionDialog({
  project,
  transition,
  onClose,
}: {
  project: ProjectDetail
  transition: (typeof TRANSITIONS)[string][number]
  onClose: () => void
}) {
  const { notify } = useToast()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const action = useProjectAction<{ action: Transition; note: string | null }>(project.id, (body) => ({
    path: `/projects/${project.id}/transition`,
    method: 'POST',
    body,
  }))
  return (
    <Dialog
      open
      onClose={onClose}
      title={`${transition.label} ?`}
      description={transition.confirm}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Annuler
          </Button>
          <Button
            loading={action.isPending}
            onClick={() =>
              action.mutate(
                { action: transition.action, note: note.trim() || null },
                {
                  onSuccess: () => {
                    notify('Statut du projet mis à jour.')
                    onClose()
                  },
                  onError: (e) => setError(errorMessage(e)),
                },
              )
            }
          >
            Confirmer
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        {error ? <Alert>{error}</Alert> : null}
        <Textarea
          label="Message au client (facultatif)"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
    </Dialog>
  )
}

function ReceptionDialog({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  const { notify } = useToast()
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const action = useProjectAction<{ accepted: true; note: string | null }>(project.id, (body) => ({
    path: `/projects/${project.id}/reception`,
    method: 'POST',
    body,
  }))
  return (
    <ConfirmDialog
      open
      title="Valider la réception des travaux ?"
      description="Après visite, vous confirmez que les travaux sont conformes. Le projet pourra ensuite être clôturé."
      confirmLabel="Valider la réception"
      onClose={onClose}
      onConfirm={async () => {
        try {
          await action.mutateAsync({ accepted: true, note: note.trim() || null })
          notify('Réception validée.')
          onClose()
        } catch (e) {
          setError(errorMessage(e))
        }
      }}
    >
      {error ? <Alert>{error}</Alert> : null}
      <Textarea
        label="Réserves ou remarques (facultatif)"
        rows={3}
        maxLength={1000}
        value={note}
        onChange={(e) => setNote(e.target.value)}
      />
    </ConfirmDialog>
  )
}

export function ProjectDetailPage() {
  const { id = '' } = useParams()
  const query = useProject(id)
  const { notify } = useToast()
  const [transition, setTransition] = useState<(typeof TRANSITIONS)[string][number] | null>(null)
  const [receiving, setReceiving] = useState(false)
  const [closing, setClosing] = useState(false)
  const close = useProjectAction<undefined>(id, () => ({ path: `/projects/${id}/close`, method: 'POST' }))
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const project = query.data
  const engineerActions = project.can_manage || project.can_reopen ? (TRANSITIONS[project.status] ?? []) : []
  return (
    <div className="flex flex-col gap-6">
      <Link
        to="/projets"
        className="text-accent text-body flex items-center gap-1 hover:underline max-md:min-h-11"
      >
        <ArrowLeft className="size-4" aria-hidden="true" />
        Projets
      </Link>
      <PageHeader
        eyebrow={project.reference}
        title={project.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge map={PROJECT_STATUS} status={project.status} />
            <span>
              Client : {project.client.first_name} {project.client.last_name} · Ingénieur :{' '}
              {project.engineer.first_name} {project.engineer.last_name}
            </span>
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to={`/projets/${project.id}/planning`} className={buttonClass('secondary')}>
              Planification
            </Link>
            {engineerActions.map((t) => (
              <Button
                key={t.action}
                variant={t.action === 'suspendre' || t.action === 'rouvrir' ? 'secondary' : 'primary'}
                onClick={() => setTransition(t)}
              >
                {t.label}
              </Button>
            ))}
            {project.can_receive ? (
              <Button onClick={() => setReceiving(true)}>Valider la réception</Button>
            ) : null}
          </div>
        }
      />
      <Card className="flex flex-col gap-4">
        <div className="flex items-center gap-3">
          <ProgressBar value={project.progress} label="Avancement global du projet" />
          <span className="text-title3 w-20 shrink-0 text-right font-semibold tabular-nums">
            {formatPercent(project.progress)}
          </span>
        </div>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-footnote text-label-2">Budget (devis accepté)</dt>
            <dd className="text-body font-semibold tabular-nums">
              <Link to={`/devis/${project.quote_id}`} className="text-accent hover:underline">
                {formatAr(project.budget)}
              </Link>
            </dd>
          </div>
          <div>
            <dt className="text-footnote text-label-2">Début</dt>
            <dd className="text-body">{formatDate(project.actual_start_date ?? project.start_date)}</dd>
          </div>
          <div>
            <dt className="text-footnote text-label-2">Fin prévue</dt>
            <dd className="text-body">{formatDate(project.planned_end_date)}</dd>
          </div>
          <div>
            <dt className="text-footnote text-label-2">Fin réelle</dt>
            <dd className="text-body">{formatDate(project.actual_end_date)}</dd>
          </div>
        </dl>
        {project.reception_validated_at ? (
          <p className="text-body text-success">
            Réception validée le {formatDateTime(project.reception_validated_at)}
            {project.reception_note ? ` — ${project.reception_note}` : ''}
          </p>
        ) : null}
        {project.closed_at ? (
          <p className="text-body text-label-2">Projet clôturé le {formatDateTime(project.closed_at)}.</p>
        ) : null}
      </Card>
      {project.warnings.length ? (
        <Alert tone="warning" title="Points d’attention">
          <ul className="list-disc pl-5">
            {project.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Alert>
      ) : null}
      {project.can_close ? <CloseBanner onClose={() => setClosing(true)} /> : null}
      {project.can_manage ? <SettingsCard key={project.id} project={project} /> : null}
      <PredictionsSection project={project} />
      <PlanningSection project={project} />
      <CriticalPathSection project={project} />
      <MaterialsSection project={project} />
      <PhotosSection project={project} />
      {transition ? (
        <TransitionDialog project={project} transition={transition} onClose={() => setTransition(null)} />
      ) : null}
      {receiving ? <ReceptionDialog project={project} onClose={() => setReceiving(false)} /> : null}
      <ConfirmDialog
        open={closing}
        title="Clôturer le projet ?"
        description="Le projet devient définitif et ses données réelles alimentent le module de prédiction."
        confirmLabel="Clôturer"
        onClose={() => setClosing(false)}
        onConfirm={async () => {
          try {
            await close.mutateAsync(undefined)
            notify('Projet clôturé.')
          } catch (e) {
            notify(errorMessage(e), 'error')
          }
          setClosing(false)
        }}
      />
    </div>
  )
}

function CloseBanner({ onClose }: { onClose: () => void }) {
  return (
    <Alert tone="success" title="Réception validée par le client">
      <span className="flex flex-wrap items-center justify-between gap-3">
        Vous pouvez maintenant clôturer le projet.
        <Button size="sm" onClick={onClose}>
          Clôturer le projet
        </Button>
      </span>
    </Alert>
  )
}
