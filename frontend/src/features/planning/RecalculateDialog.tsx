import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { useToast } from '@/components/ui/Toast'
import { errorMessage } from '@/lib/forms'
import { formatDate } from '@/lib/format'

import { useProjectAction } from '../projects/useProjectAction'

/** Recalcul explicite du planning : jamais lancé sans confirmation. */
export function RecalculateDialog({
  projectId,
  open,
  resumed,
  onClose,
}: {
  projectId: string
  open: boolean
  /** Proposé juste après la reprise des travaux. */
  resumed?: boolean
  onClose: () => void
}) {
  const { notify } = useToast()
  const recalculate = useProjectAction<undefined>(projectId, () => ({
    path: `/projects/${projectId}/planning/recalculate`,
    method: 'POST',
  }))
  return (
    <ConfirmDialog
      open={open}
      title={resumed ? 'Travaux repris. Recalculer le planning ?' : 'Recalculer le planning ?'}
      description={
        (resumed ? 'La suspension a pu rendre des dates impossibles à tenir. ' : '') +
        'Les tâches non commencées sont replacées au plus tôt, selon leurs durées et leurs dépendances. Les dates saisies à la main pour ces tâches sont remplacées. Les tâches commencées ne bougent pas.'
      }
      confirmLabel="Recalculer"
      cancelLabel={resumed ? 'Garder les dates' : 'Annuler'}
      onClose={onClose}
      onConfirm={async () => {
        try {
          const updated = await recalculate.mutateAsync(undefined)
          notify(`Planning recalculé : fin prévisionnelle le ${formatDate(updated.planned_end_date)}.`)
        } catch (error) {
          notify(errorMessage(error), 'error')
        }
        onClose()
      }}
    />
  )
}
