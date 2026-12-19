import {
  CalendarDays,
  Ellipsis,
  FolderOpen,
  LayoutDashboard,
  Wallet,
  CheckCircle2,
  type LucideIcon,
} from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router'

import { Breadcrumb } from '@/components/ui/Breadcrumb'
import { Button, buttonClass } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown'
import { Select } from '@/components/ui/Select'
import { Textarea } from '@/components/ui/Input'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert, ErrorState } from '@/components/ui/States'
import { TabNav } from '@/components/ui/TabNav'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'
import { formatDate, formatDateTime } from '@/lib/format'
import { PersonDetailsButton } from '../demands/PersonDetailsButton'
import { ProjectEditDialog, ProjectCancelDialog } from './ProjectDialogs'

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
      confirm:
        'Les travaux obligatoires doivent être achevés et vérifiés. Vous pourrez préparer la réception.',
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

type ProjectGroup = { key: string; label: string; to: string; icon: LucideIcon; children: [string, string][] }
const GROUPS: [ProjectGroup, ...ProjectGroup[]] = [
  { key: 'summary', label: 'Vue d’ensemble', to: '', icon: LayoutDashboard, children: [] },
  { key: 'planning', label: 'Travaux', to: 'planning', icon: CalendarDays, children: [] },
  {
    key: 'finance',
    label: 'Ressources et coûts',
    to: 'budget',
    icon: Wallet,
    children: [
      ['budget', 'Budget'],
      ['materiaux', 'Matériaux'],
    ],
  },
  {
    key: 'file',
    label: 'Journal',
    to: 'documents',
    icon: FolderOpen,
    children: [
      ['documents', 'Documents'],
      ['photos', 'Photographies'],
      ['historique', 'Historique'],
    ],
  },
  { key: 'reception', label: 'Réception', to: 'reception', icon: CheckCircle2, children: [] },
]

export function ProjectLayout() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { user } = useAuth()
  const query = useProject(id)
  const [transition, setTransition] = useState<(typeof TRANSITIONS)[string][number] | null>(null)
  const [editing, setEditing] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const sequence = useRef(0)
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]'))
      )
        return
      const destinations: Record<string, string> = { t: 'planning', r: 'reception', m: 'materiaux' }
      const key = event.key.toLowerCase()
      if (
        Date.now() - sequence.current < 1500 &&
        destinations[key] &&
        !(key === 'm' && user?.role_kind === 'CLIENT')
      ) {
        event.preventDefault()
        void navigate('/projets/' + id + '/' + destinations[key])
        sequence.current = 0
      } else sequence.current = key === 'g' ? Date.now() : 0
    }
    window.addEventListener('keydown', keyboard)
    return () => window.removeEventListener('keydown', keyboard)
  }, [id, navigate, user?.role_kind])
  if (query.isPending) return <PageSkeleton />
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />
  const project = query.data,
    base = `/projets/${project.id}`,
    current = pathname.slice(base.length + 1).replace(/\/$/, '')
  const tab = TABS.find(([key]) => key === current) ?? TABS[0]
  const group =
    GROUPS.find((g) => g.to === current || g.children.some(([key]) => key === current)) ?? GROUPS[0]
  const isClient = project.client.id === user?.id
  const groups = GROUPS.filter((g) => !isClient || g.key !== 'finance')
  const engineerActions = project.can_manage || project.can_reopen ? (TRANSITIONS[project.status] ?? []) : []
  let primary: ReactNode = null
  let selectedAction: Transition | undefined
  const transitionButton = (action: Transition) => {
    const found = engineerActions.find((t) => t.action === action)
    if (!found) return null
    selectedAction = action
    return <Button onClick={() => setTransition(found)}>{found.label}</Button>
  }
  // Fitts : une seule action principale, adaptée à l'état et aux prérequis du projet.
  if (project.can_receive || project.can_close)
    primary = (
      <Link to={`${base}/reception`} className={buttonClass()}>
        {project.can_receive ? 'Réceptionner les travaux' : 'Clôturer le projet'}
      </Link>
    )
  else if (project.can_manage) {
    if (project.status === 'planifie') {
      if (!project.start_date)
        primary = <Button onClick={() => setEditing(true)}>Définir le début prévu</Button>
      else if (project.tasks.length === 0)
        primary = (
          <Link to={`${base}/planning`} className={buttonClass()}>
            Établir le planning
          </Link>
        )
      else primary = transitionButton('demarrer')
    } else if (project.status === 'en_cours')
      primary = !(project.work_blockers?.length ?? (project.progress < 100 ? 1 : 0)) ? (
        transitionButton('terminer')
      ) : (
        <Link to={`${base}/planning`} className={buttonClass()}>
          Mettre à jour l’avancement
        </Link>
      )
    else if (project.status === 'suspendu') primary = transitionButton('reprendre')
  }
  const secondary: DropdownItem[] = engineerActions
    .filter((t) => t.action !== selectedAction)
    .map((t) => ({
      label: t.label,
      onSelect: () => setTransition(t),
      disabled:
        t.action === 'terminer' && !!(project.work_blockers?.length ?? (project.progress < 100 ? 1 : 0)),
    }))
  if (project.can_cancel)
    secondary.push({
      label: 'Annuler le projet',
      onSelect: () => setCanceling(true),
      destructive: true,
      separated: true,
    })
  const nextAction = project.status === 'planifie'
    ? project.tasks.length === 0
      ? 'Établir le planning du projet'
      : 'Valider le démarrage des travaux'
    : project.status === 'en_cours'
      ? project.work_blockers?.length
        ? 'Traiter les blocages signalés'
        : project.progress < 100
          ? 'Mettre à jour l’avancement des travaux'
          : 'Préparer la réception'
      : project.status === 'termine'
        ? 'Finaliser la réception et la clôture'
        : 'Consulter les prochaines actions du dossier'
  return (
    <div className="flex flex-col gap-6">
      <Breadcrumb
        items={[
          ...(isClient ? [{ label: 'Mon espace', to: '/espace' }] : []),
          { label: 'Projets', to: '/projets' },
          ...(current
            ? [{ label: project.reference, to: base }, { label: tab[1] }]
            : [{ label: project.reference }]),
        ]}
      />
      <PageHeader
        title={project.name}
        description={
          <span className="flex flex-wrap items-center gap-2">
            <StatusBadge map={PROJECT_STATUS} status={project.status} />
            <span>
              {project.reference} · {project.city}
            </span>
          </span>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2 print:hidden">
            {primary}
            {project.can_manage && !(project.status === 'planifie' && !project.start_date) ? (
              <Button variant="secondary" onClick={() => setEditing(true)}>
                {project.status === 'planifie' ? 'Modifier les dates' : 'Paramètres'}
              </Button>
            ) : null}
            <Link to={`/devis/${project.quote_id}`} className={buttonClass('secondary')}>
              Devis accepté
            </Link>
            {secondary.length ? (
              <Dropdown
                label="Autres actions du projet"
                trigger={<Ellipsis className="size-5" />}
                items={secondary}
              />
            ) : null}
          </div>
        }
      />
      <div className="bg-fill/50 text-body flex flex-wrap gap-x-8 gap-y-2 rounded-xl px-4 py-3">
        <p>
          <span className="text-label-2">{project.actual_start_date ? 'Début réel' : 'Début prévu'} : </span>
          <strong>{formatDate(project.actual_start_date ?? project.start_date)}</strong>
        </p>
        <p>
          <span className="text-label-2">{project.actual_end_date ? 'Fin réelle' : 'Fin prévue'} : </span>
          <strong>{formatDate(project.actual_end_date ?? project.planned_end_date)}</strong>
        </p>
      </div>
      <div className="border-accent/30 bg-accent-soft text-body flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3">
        <div>
          <p className="text-footnote text-accent font-semibold uppercase tracking-wide">Prochaine action</p>
          <p className="font-semibold">{nextAction}</p>
        </div>
        {primary ? <span className="text-footnote text-label-2">Action disponible ci-dessus</span> : null}
      </div>
      {project.status === 'annule' ? (
        <Alert tone="warning" title="Projet annulé — consultation uniquement">
          <p>{project.cancellation_reason}</p>
          <p className="text-footnote mt-2">
            Annulé le {formatDateTime(project.cancelled_at ?? null)}. Le devis et l’historique sont conservés.
          </p>
        </Alert>
      ) : null}
      {/* Jakob et Gestalt : repères stables, regroupement des finances et du dossier. */}
      <div className="grid items-start gap-6 lg:grid-cols-[12rem_minmax(0,1fr)]">
        <aside className="lg:sticky lg:top-28 print:hidden">
          <div className="lg:hidden">
            <Select
              label="Rubrique du projet"
              value={group.to}
              options={groups.map((g) => ({ value: g.to, label: g.label }))}
              onChange={(e) => {
                const link = base + (e.target.value ? `/${e.target.value}` : '')
                void navigate(link)
              }}
            />
          </div>
          <nav
            aria-label="Rubriques du projet"
            className="border-separator bg-surface hidden flex-col gap-1 rounded-xl border p-2 lg:flex"
          >
            {groups.map((g) => {
              const Icon = g.icon
              return (
                <Link
                  key={g.key}
                  to={g.to ? `${base}/${g.to}` : base}
                  aria-current={group === g ? 'page' : undefined}
                  className={`rounded-control text-body flex min-h-11 items-center gap-3 px-3 py-3 font-semibold ${group === g ? 'bg-accent-soft text-accent' : 'hover:bg-fill'}`}
                >
                  <Icon className="size-4 shrink-0" />
                  {g.label}
                </Link>
              )
            })}
          </nav>
          <div className="mt-4 hidden flex-col items-start gap-1 lg:flex">
            <p className="text-footnote text-label-2 mb-1">Contacts du dossier</p>
            {user?.role_kind !== 'CLIENT' ? (
              <PersonDetailsButton requestId={project.request_id} person={project.client} kind="client" />
            ) : null}
            {user?.role_kind !== 'ENGINEER' ? (
              <PersonDetailsButton requestId={project.request_id} person={project.engineer} kind="engineer" />
            ) : null}
          </div>
        </aside>
        <div className="flex min-w-0 flex-col gap-5">
          {/* Hick : seuls les sous-onglets du groupe choisi sont affichés. */}
          {group.children.length ? (
            <TabNav
              label={group.key === 'finance' ? 'Rubriques financières' : 'Rubriques du dossier'}
              items={group.children.map(([key, label]) => ({
                to: `${base}/${key}`,
                label,
                active: current === key,
              }))}
            />
          ) : null}
          <details className="text-footnote">
            <summary>Aide aux raccourcis</summary>G puis T pour Travaux, G puis R pour Réception
            {!isClient && ', G puis M pour Matériaux'}. Les raccourcis sont désactivés pendant la saisie.
          </details>
          <Outlet context={project} />
        </div>
      </div>
      {transition ? (
        <TransitionDialog project={project} transition={transition} onClose={() => setTransition(null)} />
      ) : null}
      {editing ? <ProjectEditDialog id={project.id} onClose={() => setEditing(false)} /> : null}
      {canceling ? <ProjectCancelDialog project={project} onClose={() => setCanceling(false)} /> : null}
    </div>
  )
}
