import { useState } from 'react'
import { Link, Outlet, useLocation, useParams } from 'react-router'

import { Breadcrumb } from '@/components/ui/Breadcrumb'
import { Button, buttonClass } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Textarea } from '@/components/ui/Input'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { TabNav } from '@/components/ui/TabNav'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'

import { PROJECT_STATUS } from '../business/labels'
import { useProject } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import type { ProjectDetail } from '../business/types'
import { useProjectAction } from './useProjectAction'

const TABS = [
  ['', 'Vue d’ensemble'],
  ['planning', 'Planning'],
  ['budget', 'Budget'],
  ['materiaux', 'Matériaux'],
  ['photos', 'Photographies'],
  ['documents', 'Documents'],
  ['historique', 'Historique'],
  ['reception', 'Réception'],
] as const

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

/** En-tête, fil d'Ariane et onglets communs à toutes les pages d'un projet. */
export function ProjectLayout() {
  const { id = '' } = useParams()
  const { pathname } = useLocation()
  const { user } = useAuth()
  const query = useProject(id)
  const [transition, setTransition] = useState<(typeof TRANSITIONS)[string][number] | null>(null)
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const project = query.data
  const base = `/projets/${project.id}`
  const current = pathname.slice(base.length + 1).replace(/\/$/, '')
  const tab = TABS.find(([key]) => key === current) ?? TABS[0]
  const isClient = project.client.id === user?.id
  const engineerActions = project.can_manage || project.can_reopen ? (TRANSITIONS[project.status] ?? []) : []
  return (
    <div className="flex flex-col gap-6">
      <Breadcrumb
        items={[
          ...(isClient ? [{ label: 'Mon espace', to: '/espace' }] : []),
          { label: 'Projets', to: '/projets' },
          ...(tab[0]
            ? [{ label: project.reference, to: base }, { label: tab[1] }]
            : [{ label: project.reference }]),
        ]}
      />
      <PageHeader
        title={project.name}
        description={
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <StatusBadge map={PROJECT_STATUS} status={project.status} />
            <span>
              {project.city} ·{' '}
              {isClient
                ? `Ingénieur : ${project.engineer.first_name} ${project.engineer.last_name}`
                : `Client : ${project.client.first_name} ${project.client.last_name}`}
            </span>
          </span>
        }
        actions={
          <div className="flex flex-wrap gap-2 print:hidden">
            {engineerActions.map((t) => (
              <Button
                key={t.action}
                variant={t.action === 'suspendre' || t.action === 'rouvrir' ? 'secondary' : 'primary'}
                onClick={() => setTransition(t)}
              >
                {t.label}
              </Button>
            ))}
            {(project.can_receive || project.can_close) && tab[0] !== 'reception' ? (
              <Link to={`${base}/reception`} className={buttonClass()}>
                {project.can_receive ? 'Réceptionner les travaux' : 'Clôturer le projet'}
              </Link>
            ) : null}
          </div>
        }
      />
      <TabNav
        label="Rubriques du projet"
        items={TABS.map((t) => ({ to: t[0] ? `${base}/${t[0]}` : base, label: t[1], active: t === tab }))}
      />
      <Outlet context={project} />
      {transition ? (
        <TransitionDialog project={project} transition={transition} onClose={() => setTransition(null)} />
      ) : null}
    </div>
  )
}
