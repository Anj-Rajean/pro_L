import { Ellipsis } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router'

import { Breadcrumb } from '@/components/ui/Breadcrumb'
import { Button, buttonClass } from '@/components/ui/Button'
import { Dialog } from '@/components/ui/Dialog'
import { Dropdown, type DropdownItem } from '@/components/ui/Dropdown'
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

import { formatPercent, PROJECT_STATUS } from '../business/labels'
import { useProject } from '../business/queries'
import { StatusBadge } from '../business/StatusBadge'
import { contractGap } from '../business/journey'
import type { ProjectDetail } from '../business/types'
import { progressTasks } from '../planning/taskActions'
import { RecalculateDialog } from '../planning/RecalculateDialog'
import { ProgressPicker } from './ProgressPicker'
import { useProjectAction } from './useProjectAction'

interface Page {
  /** Adresse sous `/projets/:id/`. */
  key: string
  label: string
  /** Raccourci clavier : G puis cette lettre. */
  shortcut: string
}
/** Six rubriques ; chaque page garde son adresse. `internal` : jamais montrée au client. */
const TABS: { label: string; pages: Page[]; internal?: boolean }[] = [
  {
    label: 'Vue générale',
    pages: [
      { key: '', label: 'Résumé', shortcut: 'a' },
      { key: 'historique', label: 'Journal', shortcut: 'j' },
    ],
  },
  { label: 'Planning', pages: [{ key: 'planning', label: 'Planning', shortcut: 't' }] },
  {
    label: 'Suivi',
    pages: [
      { key: 'suivi', label: 'Avancement', shortcut: 's' },
      { key: 'photos', label: 'Photos', shortcut: 'p' },
    ],
  },
  {
    label: 'Ressources',
    internal: true,
    pages: [
      { key: 'materiaux', label: 'Matériaux', shortcut: 'm' },
      { key: 'ouvriers', label: 'Main-d’œuvre', shortcut: 'o' },
    ],
  },
  { label: 'Finances', internal: true, pages: [{ key: 'budget', label: 'Finances', shortcut: 'f' }] },
  {
    label: 'Documents',
    pages: [
      { key: 'documents', label: 'Pièces du dossier', shortcut: 'd' },
      { key: 'reception', label: 'Réception', shortcut: 'r' },
    ],
  },
]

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
  onResumed,
}: {
  project: ProjectDetail
  transition: (typeof TRANSITIONS)[string][number]
  onClose: () => void
  onResumed: () => void
}) {
  const incomplete =
    transition.action === 'demarrer'
      ? project.tasks.filter(
          (t) => !t.archive_reason && !t.has_children && (t.duration_days === null || !t.start_date),
        )
      : []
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
                    if (transition.action === 'reprendre' && project.tasks.length) onResumed()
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
        {incomplete.length > 0 && (
          <Alert tone="warning" title={`Planning incomplet (${incomplete.length})`}>
            <p>Ces tâches ne compteront ni dans la fin prévisionnelle ni dans le chemin critique.</p>
            <ul className="max-h-40 list-disc overflow-y-auto pl-5">
              {incomplete.map((t) => (
                <li key={t.id}>
                  {t.name} ·{' '}
                  {[t.duration_days === null && 'sans durée', !t.start_date && 'sans date']
                    .filter(Boolean)
                    .join(', ')}
                </li>
              ))}
            </ul>
          </Alert>
        )}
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
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const { user } = useAuth()
  const query = useProject(id)
  const [transition, setTransition] = useState<(typeof TRANSITIONS)[string][number] | null>(null)
  const [editing, setEditing] = useState(false)
  const [canceling, setCanceling] = useState(false)
  const [resumed, setResumed] = useState(false)
  const [updating, setUpdating] = useState(false)
  const sequence = useRef(0)
  useEffect(() => {
    const keyboard = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        const form = document.querySelector<HTMLFormElement>('dialog[open] form[data-planning-form]')
        if (form) {
          event.preventDefault()
          if (!event.repeat) form.requestSubmit()
        }
        return
      }
      if (document.querySelector('dialog[open]') || event.repeat) return
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest('input,textarea,select,[contenteditable="true"],[role="dialog"]'))
      )
        return
      const key = event.key.toLowerCase()
      if (key === '/') {
        const target = document.querySelector<HTMLInputElement>('input[data-task-search]')
        if (target) {
          event.preventDefault()
          target.focus()
        }
        return
      }
      const tab = TABS.filter((t) => !t.internal || user?.role_kind !== 'CLIENT')
        .flatMap((t) => t.pages)
        .find((p) => p.shortcut === key)
      if (Date.now() - sequence.current < 1500 && tab) {
        event.preventDefault()
        void navigate('/projets/' + id + (tab.key ? '/' + tab.key : ''))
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
  const planning = current === 'planning'
  const href = (key: string) => (key ? `${base}/${key}` : base)
  const tab = TABS.find((t) => t.pages.some((p) => p.key === current))
  const page = tab?.pages.find((p) => p.key === current)
  const isClient = project.client.id === user?.id || user?.role_kind === 'CLIENT'
  const groups = TABS.filter((t) => !isClient || !t.internal)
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
        primary = !planning && (
          <Link to={`${base}/planning`} className={buttonClass()}>
            Établir le planning
          </Link>
        )
      else primary = transitionButton('demarrer')
    } else if (project.status === 'en_cours')
      primary = !(project.work_blockers?.length ?? (project.progress < 100 ? 1 : 0)) ? (
        transitionButton('terminer')
      ) : progressTasks(project).length > 0 ? (
        <Button onClick={() => setUpdating(true)}>Mettre à jour l’avancement</Button>
      ) : (
        !planning && (
          <Link to={`${base}/planning`} className={buttonClass()}>
            Ouvrir le planning
          </Link>
        )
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
  const canEditDates = project.can_manage && !(project.status === 'planifie' && !project.start_date)
  if (planning && canEditDates)
    secondary.unshift({ label: 'Paramètres du projet', onSelect: () => setEditing(true) })
  const nextAction = project.closed_at
    ? 'Projet clôturé'
    : project.status === 'annule'
      ? 'Dossier en lecture seule'
      : project.status === 'suspendu'
        ? 'Reprendre les travaux'
        : project.handover?.pdf_error
          ? 'Relancer le PV'
          : project.handover?.dispute
            ? 'Corriger le dossier contesté'
            : project.handover?.delivery && !project.handover.accepted_at
              ? 'Décision du client attendue'
              : project.status === 'planifie'
                ? project.tasks.length === 0
                  ? 'Établir le planning du projet'
                  : 'Valider le démarrage des travaux'
                : project.status === 'en_cours'
                  ? project.work_blockers?.length
                    ? 'Terminer ou vérifier les tâches restantes'
                    : project.progress < 100
                      ? 'Mettre à jour l’avancement'
                      : 'Préparer la réception'
                  : project.status === 'termine'
                    ? 'Finaliser la réception et la clôture'
                    : 'Consulter les prochaines actions du dossier'
  const summary = (
    <>
      {current && (
        <div className="bg-fill/50 text-body flex flex-wrap gap-x-8 gap-y-2 rounded-xl px-4 py-3">
          <p>
            <span className="text-label-2">
              {project.actual_start_date ? 'Début réel' : 'Début prévu'} :{' '}
            </span>
            <strong>{formatDate(project.actual_start_date ?? project.start_date)}</strong>
          </p>
          <p>
            <span className="text-label-2">
              {project.actual_end_date ? 'Fin réelle' : 'Fin prévisionnelle'} :{' '}
            </span>
            <strong>{formatDate(project.actual_end_date ?? project.planned_end_date)}</strong>
          </p>
          {project.contract_end_date && (
            <p>
              <span className="text-label-2">Échéance contractuelle : </span>
              <strong>{formatDate(project.contract_end_date)}</strong>
              {contractGap(project) && ` · ${contractGap(project)}`}
            </p>
          )}
          <p>
            Avancement ·{' '}
            <strong>
              {project.progress_available === false ? 'À planifier' : formatPercent(project.progress)}
            </strong>
          </p>
          <p>
            Client · {project.client.first_name} {project.client.last_name}
          </p>
        </div>
      )}
      <div className="bg-surface rounded-card border-separator text-body flex flex-wrap items-center justify-between gap-3 border px-5 py-4">
        <div>
          <p className="text-footnote text-accent mb-1 font-medium">Prochaine action</p>
          <p className="text-headline font-semibold tracking-tight">{nextAction}</p>
        </div>
        {primary ? (
          <span className="text-footnote text-label-2">
            {project.handover?.delivery && !project.handover.accepted_at && !project.handover.dispute
              ? 'Client'
              : 'Ingénieur responsable'}
          </span>
        ) : null}
      </div>
    </>
  )
  const shortcuts = (
    <div className="text-footnote flex flex-wrap items-center gap-x-5 gap-y-2 font-medium">
      {planning && (
        <Link className="text-accent" to={`/devis/${project.quote_id}`}>
          Devis accepté
        </Link>
      )}
      <Link className="text-accent" to={base + '/documents'}>
        Documents
      </Link>
      {!isClient && (
        <Link className="text-accent" to={base + '/budget'}>
          Ressources et coûts
        </Link>
      )}
      {user?.role_kind !== 'CLIENT' && (
        <PersonDetailsButton requestId={project.request_id} person={project.client} kind="client" />
      )}
      {user?.role_kind !== 'ENGINEER' && (
        <PersonDetailsButton requestId={project.request_id} person={project.engineer} kind="engineer" />
      )}
      <details className="ml-auto">
        <summary className="text-label-2 cursor-pointer">Aide aux raccourcis</summary>
        {groups
          .flatMap((t) => t.pages)
          .map((p) => (
            <p key={p.key}>
              G puis {p.shortcut.toUpperCase()} · {p.label}
            </p>
          ))}
      </details>
    </div>
  )
  return (
    <div className={planning ? 'flex flex-col gap-2.5' : 'flex flex-col gap-4'}>
      <Breadcrumb
        items={[
          ...(isClient ? [{ label: 'Mon espace', to: '/espace' }] : []),
          { label: 'Projets', to: '/projets' },
          ...(current
            ? [{ label: project.reference, to: base }, { label: page?.label ?? 'Projet' }]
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
              {!current && ` · Client · ${project.client.first_name} ${project.client.last_name}`}
            </span>
          </span>
        }
        actions={
          <div className="flex max-w-full flex-wrap items-center gap-2 max-lg:max-w-80 print:hidden [&>a]:rounded-full [&>button]:rounded-full">
            {primary}
            {!planning && canEditDates ? (
              <Button variant="secondary" size="md" onClick={() => setEditing(true)}>
                Paramètres du projet
              </Button>
            ) : null}
            {!planning && (
              <Link to={`/devis/${project.quote_id}`} className={buttonClass('secondary')}>
                Devis accepté
              </Link>
            )}
            {secondary.length ? (
              <Dropdown
                label="Autres actions du projet"
                trigger={<Ellipsis className="size-5" />}
                triggerClassName={buttonClass('secondary', 'md', 'rounded-full! px-3!')}
                items={secondary}
              />
            ) : null}
          </div>
        }
      />
      {planning ? (
        <details>
          <summary className="text-footnote text-label-2 hover:text-accent w-fit cursor-pointer py-1 font-medium">
            Détails du projet et raccourcis
          </summary>
          <div className="mt-2 grid gap-3">
            {summary}
            {shortcuts}
          </div>
        </details>
      ) : (
        summary
      )}
      {project.status === 'annule' ? (
        <Alert tone="warning" title="Projet annulé — consultation uniquement">
          <p>{project.cancellation_reason}</p>
          <p className="text-footnote mt-2">
            Annulé le {formatDateTime(project.cancelled_at ?? null)}. Le devis et l’historique sont conservés.
          </p>
        </Alert>
      ) : null}
      <div className="bg-background sticky top-20 z-10 min-w-0">
        <TabNav
          label="Rubriques du projet"
          items={groups.map((t) => ({
            label: t.label,
            to: href(t.pages[0]?.key ?? ''),
            active: t === tab,
          }))}
        />
      </div>
      {tab && tab.pages.length > 1 && groups.includes(tab) && (
        <TabNav
          variant="segmented"
          label={`Pages de la rubrique ${tab.label}`}
          items={tab.pages.map((p) => ({ label: p.label, to: href(p.key), active: p.key === current }))}
        />
      )}
      {!planning && shortcuts}
      <div className="min-w-0">
        <Outlet context={project} />
      </div>
      {transition ? (
        <TransitionDialog
          project={project}
          transition={transition}
          onClose={() => setTransition(null)}
          onResumed={() => setResumed(true)}
        />
      ) : null}
      {editing ? <ProjectEditDialog id={project.id} onClose={() => setEditing(false)} /> : null}
      {canceling ? <ProjectCancelDialog project={project} onClose={() => setCanceling(false)} /> : null}
      {updating ? <ProgressPicker project={project} onClose={() => setUpdating(false)} /> : null}
      <RecalculateDialog projectId={project.id} open={resumed} resumed onClose={() => setResumed(false)} />
    </div>
  )
}
