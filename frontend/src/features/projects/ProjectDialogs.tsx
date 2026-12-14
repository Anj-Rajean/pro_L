import { useState } from 'react'
import { Button } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Textarea } from '@/components/ui/Input'
import { Alert, ErrorState } from '@/components/ui/States'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'
import { useProject } from '../business/queries'
import type { ProjectSummary } from '../business/types'
import { ProjectSettings } from './ProjectSettings'
import { useProjectAction } from './useProjectAction'

export function ProjectEditDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const query = useProject(id)
  return (
    <Dialog
      open
      onClose={onClose}
      title="Paramètres du projet"
      size="lg"
      description="Le début reste modifiable tant que les travaux n’ont pas démarré."
    >
      {query.isPending ? (
        <PageSkeleton />
      ) : query.isError ? (
        <ErrorState error={query.error} />
      ) : (
        <ProjectSettings project={query.data} compact onSaved={onClose} />
      )}
    </Dialog>
  )
}
export function ProjectCancelDialog({ project, onClose }: { project: ProjectSummary; onClose: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const { notify } = useToast()
  const cancel = useProjectAction<{ reason: string }>(project.id, (body) => ({
    path: `/projects/${project.id}/cancel`,
    method: 'POST',
    body,
  }))
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Annuler ${project.reference} ?`}
      description="L’annulation est définitive. Le devis, les données du projet et son historique restent consultables."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Retour
          </Button>
          <Button
            variant="destructive"
            disabled={!reason.trim()}
            loading={cancel.isPending}
            onClick={() =>
              cancel.mutate(
                { reason: reason.trim() },
                {
                  onSuccess: () => {
                    notify('Projet annulé. Le client et l’ingénieur sont informés.')
                    onClose()
                  },
                  onError: (e) => setError(errorMessage(e)),
                },
              )
            }
          >
            Confirmer l’annulation
          </Button>
        </>
      }
    >
      <p className="text-headline mb-4 font-semibold">{project.name}</p>
      {error ? <Alert>{error}</Alert> : null}
      <Textarea
        label="Motif de l’annulation"
        required
        rows={4}
        maxLength={1000}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />
    </Dialog>
  )
}
