import { Check, Circle } from 'lucide-react'
import { useState } from 'react'

import { Button } from '@/components/ui/Button'
import { ConfirmDialog } from '@/components/ui/ConfirmDialog'
import { FactList } from '@/components/ui/FactList'
import { Textarea } from '@/components/ui/Input'
import { SettingsSection } from '@/components/ui/Settings'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { formatDate, formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/forms'

import type { ProjectDetail } from '../business/types'
import { useProjectAction } from './useProjectAction'
import { useProjectContext } from './useProjectContext'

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

/** Réception par le client, puis clôture par l'ingénieur. */
export function ReceptionPage() {
  const project = useProjectContext()
  const { notify } = useToast()
  const [receiving, setReceiving] = useState(false)
  const [closing, setClosing] = useState(false)
  const close = useProjectAction<undefined>(project.id, () => ({
    path: `/projects/${project.id}/close`,
    method: 'POST',
  }))
  const leaves = project.tasks.filter((t) => !t.has_children)
  const finished = leaves.filter((t) => t.status === 'terminee').length
  const declared = ['termine', 'receptionne', 'cloture'].includes(project.status)
  const steps: [string, boolean, string][] = [
    [
      'Toutes les tâches sont terminées',
      leaves.length > 0 && finished === leaves.length,
      `${finished} sur ${leaves.length}`,
    ],
    [
      'L’ingénieur a déclaré les travaux achevés',
      declared,
      declared ? formatDate(project.actual_end_date) : 'En attente',
    ],
    [
      'Le client a validé la réception',
      project.reception_validated_at !== null,
      project.reception_validated_at ? formatDateTime(project.reception_validated_at) : 'En attente',
    ],
    [
      'L’ingénieur a clôturé le projet',
      project.closed_at !== null,
      project.closed_at ? formatDateTime(project.closed_at) : 'En attente',
    ],
  ]
  return (
    <div className="grid items-start gap-6 lg:grid-cols-2">
      <SettingsSection title="Étapes de la réception">
        <ol className="divide-separator divide-y">
          {steps.map(([label, done, detail]) => (
            <li key={label} className="flex items-start gap-3 px-4 py-3.5 sm:px-5">
              {done ? (
                <Check className="text-success mt-0.5 size-5 shrink-0" aria-hidden="true" />
              ) : (
                <Circle className="text-label-3 mt-0.5 size-5 shrink-0" aria-hidden="true" />
              )}
              <span className="min-w-0">
                <span className="text-body block font-medium">
                  {label}
                  <span className="sr-only">{done ? ' : fait' : ' : à faire'}</span>
                </span>
                <span className="text-footnote text-label-2 block">{detail}</span>
              </span>
            </li>
          ))}
        </ol>
      </SettingsSection>
      <SettingsSection padded title="Réception des travaux">
        <div className="flex flex-col items-start gap-5">
          <FactList
            facts={[
              ['Fin prévue', formatDate(project.planned_end_date)],
              ['Fin réelle', formatDate(project.actual_end_date)],
              ['Réception', formatDateTime(project.reception_validated_at)],
            ]}
          />
          {project.reception_note ? (
            <div>
              <p className="text-footnote text-label-2">Réserves ou remarques du client</p>
              <p className="text-body whitespace-pre-line">{project.reception_note}</p>
            </div>
          ) : null}
          {project.can_receive ? (
            <>
              <p className="text-body">Visitez le chantier avec l’ingénieur avant de valider la réception.</p>
              <Button onClick={() => setReceiving(true)}>Valider la réception</Button>
            </>
          ) : null}
          {project.can_close ? (
            <>
              <p className="text-body">Le client a validé la réception : vous pouvez clôturer le projet.</p>
              <Button onClick={() => setClosing(true)}>Clôturer le projet</Button>
            </>
          ) : null}
          {declared ? null : (
            <p className="text-body text-label-2">
              La réception sera possible lorsque l’ingénieur aura déclaré les travaux achevés.
            </p>
          )}
        </div>
      </SettingsSection>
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
