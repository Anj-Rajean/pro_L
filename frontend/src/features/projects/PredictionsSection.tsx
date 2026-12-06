import { Sparkles } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { Dialog } from '@/components/ui/Dialog'
import { Textarea } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
import { formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import { formatAr, formatNumber, PREDICTION_STATUS } from '../business/labels'
import { StatusBadge } from '../business/StatusBadge'
import type { Prediction, ProjectDetail } from '../business/types'
import { useProjectAction } from './useProjectAction'

function ProposalSummary({ prediction }: { prediction: Prediction }) {
  const p = prediction.resources
  return (
    <div className="flex flex-col gap-3">
      <dl className="grid gap-3 sm:grid-cols-3">
        <div>
          <dt className="text-footnote text-label-2">Coût estimé</dt>
          <dd className="text-headline font-semibold tabular-nums">{formatAr(prediction.cost)}</dd>
        </div>
        <div>
          <dt className="text-footnote text-label-2">Durée</dt>
          <dd className="text-headline font-semibold">
            {formatNumber(prediction.duration_months)} mois ({p.total_days} jours)
          </dd>
        </div>
        <div>
          <dt className="text-footnote text-label-2">Effectif moyen</dt>
          <dd className="text-headline font-semibold">{p.workers} ouvriers</dd>
        </div>
      </dl>
      <details>
        <summary className="text-accent text-body cursor-pointer font-semibold">
          {p.stages.length} étapes, {p.stages.reduce((n, s) => n + s.tasks.length, 0)} tâches,{' '}
          {p.materials.length} matériaux
        </summary>
        <ol className="mt-3 flex list-decimal flex-col gap-2 pl-5">
          {p.stages.map((s) => (
            <li key={s.name} className="text-body">
              <span className="font-semibold">{s.name}</span>
              {s.parallel ? <span className="text-label-2"> (tâches en parallèle)</span> : null}
              <ul className="text-footnote text-label-2">
                {s.tasks.map((t) => (
                  <li key={t.name}>
                    {t.name} : {t.days} j, {t.workers} ouvrier(s)
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </details>
    </div>
  )
}

function ReviewDialog({
  project,
  prediction,
  onClose,
}: {
  project: ProjectDetail
  prediction: Prediction
  onClose: () => void
}) {
  const { notify } = useToast()
  const hasTasks = project.tasks.length > 0
  const [apply, setApply] = useState(!hasTasks)
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const review = useProjectAction<{ decision: 'valider' | 'rejeter'; apply: boolean; note: string | null }>(
    project.id,
    (body) => ({
      path: `/projects/${project.id}/predictions/${prediction.id}/review`,
      method: 'POST',
      body,
    }),
  )
  const submit = (decision: 'valider' | 'rejeter') => {
    setError(null)
    review.mutate(
      { decision, apply: decision === 'valider' && apply, note: note.trim() || null },
      {
        onSuccess: () => {
          notify(
            decision === 'rejeter'
              ? 'Prédiction rejetée.'
              : apply
                ? 'Planning validé et appliqué.'
                : 'Prédiction validée.',
          )
          onClose()
        },
        onError: (e) => setError(errorMessage(e)),
      },
    )
  }
  return (
    <Dialog
      open
      onClose={onClose}
      title="Examiner la proposition"
      description="Les prédictions ne sont utilisées qu’après votre validation (RG15)."
      size="lg"
      footer={
        <>
          <Button variant="destructive-plain" loading={review.isPending} onClick={() => submit('rejeter')}>
            Rejeter
          </Button>
          <Button loading={review.isPending} onClick={() => submit('valider')}>
            Valider
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error ? <Alert>{error}</Alert> : null}
        <ProposalSummary prediction={prediction} />
        <Checkbox
          label="Appliquer au projet (créer les étapes, les tâches datées, les dépendances et les matériaux)"
          description={
            hasTasks
              ? 'Le projet a déjà des tâches : la proposition ne peut être que validée, pas appliquée.'
              : project.start_date
                ? undefined
                : 'Renseignez d’abord la date de début du projet.'
          }
          checked={apply}
          disabled={hasTasks}
          onChange={(e) => setApply(e.target.checked)}
        />
        <Textarea
          label="Note (facultatif)"
          rows={2}
          maxLength={1000}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </div>
    </Dialog>
  )
}

export function PredictionsSection({ project }: { project: ProjectDetail }) {
  const { can, user } = useAuth()
  const { notify } = useToast()
  const [reviewing, setReviewing] = useState<Prediction | null>(null)
  const propose = useProjectAction<undefined>(project.id, () => ({
    path: `/projects/${project.id}/planning/propose`,
    method: 'POST',
  }))
  const canReview = project.can_manage && can('predictions.validate') && project.engineer.id === user?.id
  if (!project.can_manage && project.predictions.length === 0) return null
  return (
    <SettingsSection
      padded
      title="Prédiction du planning"
      description="Le module de prédiction propose étapes, durées, effectifs et matériaux à partir des caractéristiques de la maison."
    >
      <div className="flex flex-col gap-4">
        {project.predictions.map((p) => (
          <article key={p.id} className="rounded-card border-separator flex flex-col gap-3 border p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <StatusBadge map={PREDICTION_STATUS} status={p.status} />
                <span className="text-footnote text-label-2">
                  {p.method === 'modele' ? `Modèle v${p.model_version ?? '?'}` : 'Référentiel'} ·{' '}
                  {formatDateTime(p.created_at)}
                </span>
              </div>
              {p.status === 'proposee' && canReview ? (
                <Button size="sm" onClick={() => setReviewing(p)}>
                  Examiner
                </Button>
              ) : null}
            </div>
            <ProposalSummary prediction={p} />
            {p.review_note ? <p className="text-footnote text-label-2">Note : {p.review_note}</p> : null}
          </article>
        ))}
        {project.can_manage && can('tasks.create') ? (
          <div>
            <Button
              variant="secondary"
              icon={<Sparkles className="size-4" aria-hidden="true" />}
              loading={propose.isPending}
              onClick={() =>
                propose.mutate(undefined, {
                  onSuccess: () => notify('Proposition de planning générée.'),
                  onError: (e) => notify(errorMessage(e), 'error'),
                })
              }
            >
              Proposer un planning
            </Button>
          </div>
        ) : null}
      </div>
      {reviewing ? (
        <ReviewDialog project={project} prediction={reviewing} onClose={() => setReviewing(null)} />
      ) : null}
    </SettingsSection>
  )
}
