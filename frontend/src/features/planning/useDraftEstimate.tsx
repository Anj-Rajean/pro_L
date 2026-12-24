import { Sparkles } from 'lucide-react'
import { useCallback, useId, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import type { ProjectDetail } from '../business/types'
import {
  EstimateContent,
  ProjectEstimateDialog,
  type ProjectEstimate,
  type Draft,
  type Calculation,
} from './ProjectEstimates'
import { useEstimateAccess, estimateKey } from './useEstimates'

/** L’aperçu ne crée rien. La proposition conservée cible toujours la version enregistrée. */
export function useDraftEstimate(
  project: ProjectDetail,
  draft: Draft,
  onClose: () => void,
  blockedReason?: string | null,
  onAcceptDuration?: (duration: number) => void,
) {
  const { writable } = useEstimateAccess(project)
  const { notify } = useToast()
  const qc = useQueryClient()
  const reasonId = useId()
  const [expandedKey, setExpandedKey] = useState<string | null>(null)
  const [preview, setPreview] = useState<{ key: string; body: Calculation; duration?: number } | null>(null)
  const [review, setReview] = useState<{ project: ProjectDetail; estimate: ProjectEstimate } | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [calculating, setCalculating] = useState(false)
  const [saving, setSaving] = useState(false)
  const blocked = blockedReason?.trim() || undefined
  const available = writable
  const key = JSON.stringify(draft)
  const expanded = expandedKey === key && !blocked && available
  if (expandedKey && !expanded) {
    setAccepted(false)
    setExpandedKey(null)
    setCalculating(false)
  }
  const handlePreview = useCallback(
    (value: Calculation | null, duration?: number) => {
      setPreview(value ? { key, body: value, duration } : null)
    },
    [key],
  )
  if (preview && preview.key !== key) setPreview(null)
  const body = available && !blocked && expanded && preview?.key === key ? preview.body : null
  const finish = async (updated: ProjectDetail) => {
    if (!body) return onClose()
    const previous = draft.kind === 'task' ? project.tasks : project.stages
    const current = draft.kind === 'task' ? updated.tasks : updated.stages
    const created = current.filter(
      (item) => item.name === draft.name.trim() && !previous.some((old) => old.id === item.id),
    )
    const id = draft.id ?? (created.length === 1 ? created[0]?.id : undefined)
    if (!id) {
      notify('Enregistrement effectué. Ouvrez la fiche pour relancer l’estimation.', 'error')
      return onClose()
    }
    setSaving(true)
    try {
      const estimate = await api<ProjectEstimate>(`/projects/${project.id}/estimates`, {
        method: 'POST',
        body: { ...body, target_id: id },
      })
      void qc.invalidateQueries({ queryKey: estimateKey(project.id) })
      setReview({ project: updated, estimate })
    } catch (error) {
      notify('Enregistrement effectué. Estimation non conservée. ' + errorMessage(error), 'error')
      onClose()
    } finally {
      setSaving(false)
    }
  }
  const stage = draft.kind === 'stage'
  const dismiss = () => {
    setAccepted(false)
    setExpandedKey(null)
    setCalculating(false)
    setPreview(null)
  }
  const toggle = () => {
    if (blocked) return
    if (accepted) {
      setAccepted(false)
      return
    }
    if (expanded) dismiss()
    else setExpandedKey(key)
  }
  const durationAction =
    available && stage ? (
      <button
        type="button"
        aria-label="IA · durée"
        aria-expanded={expanded && !accepted}
        aria-describedby={blocked ? reasonId : undefined}
        title={blocked ?? 'Estimer la durée de l’étape'}
        disabled={!!blocked}
        onClick={toggle}
        className="text-accent text-footnote hover:bg-accent-soft aria-expanded:bg-accent-soft disabled:text-label-3 inline-flex h-8 items-center gap-1 rounded-full px-2 font-medium transition-colors disabled:cursor-not-allowed disabled:hover:bg-transparent"
      >
        <Sparkles aria-hidden="true" className="size-3.5" /> IA
      </button>
    ) : null
  const panel =
    available && (!stage || blocked || (expanded && !accepted)) ? (
      <section
        className={stage ? 'text-footnote' : 'border-separator mt-5 border-t pt-4'}
        aria-label="Estimation IA"
      >
        {!stage && (
          <Button
            variant="plain"
            className="rounded-full!"
            icon={<Sparkles className="size-4" aria-hidden="true" />}
            aria-expanded={blocked ? undefined : expanded}
            aria-describedby={blocked ? reasonId : undefined}
            disabled={!!blocked}
            title={blocked}
            onClick={toggle}
          >
            {expanded ? 'Ignorer l’estimation' : 'Estimation IA'}
          </Button>
        )}
        {blocked ? (
          <p id={reasonId} className="text-footnote text-label-2 mt-2">
            <span>{blocked}</span>
            {draft.kind === 'stage' &&
              !draft.id &&
              ' Enregistrez l’étape, puis ajoutez une tâche pour estimer sa durée.'}
          </p>
        ) : null}
        {!blocked && expanded && (
          <div className="mt-4 grid gap-3">
            <p className="text-label-2 text-footnote">
              {draft.kind === 'stage'
                ? 'La durée estimée sert à comparer le planning. Les dates des tâches restent inchangées.'
                : 'Enregistrez pour comparer la proposition au planning. Vous choisirez ensuite les valeurs à appliquer.'}
            </p>
            <EstimateContent
              key={key}
              project={project}
              draft={draft}
              onBusy={setCalculating}
              onPreview={handlePreview}
              onClose={onClose}
            />
            {stage && body && preview?.duration != null && (
              <div className="flex gap-4 font-medium">
                {preview.duration > 0 && preview.duration <= 1000 && (
                  <button
                    type="button"
                    className="text-accent py-2"
                    onClick={() => {
                      if (preview.duration != null) {
                        onAcceptDuration?.(preview.duration)
                        setAccepted(true)
                      }
                    }}
                  >
                    Accepter
                  </button>
                )}
                <button type="button" className="text-label-2 py-2" onClick={dismiss}>
                  Ignorer
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    ) : null
  return {
    panel,
    durationAction,
    dismiss,
    finish,
    saving,
    calculating,
    ready: !!body,
    review: review && (
      <ProjectEstimateDialog project={review.project} initial={review.estimate} onClose={onClose} />
    ),
  }
}
