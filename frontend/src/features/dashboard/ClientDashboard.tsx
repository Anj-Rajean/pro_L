import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { SelectControl } from '@/components/ui/Select'
import { buttonClass } from '@/components/ui/Button'
import { PageHeader } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'
import { formatDate, today as todayIso } from '@/lib/format'

import { defaultPlan, preset } from '../architecture/models'
import { RecordHouse } from '../architecture/RecordHouse'
import { ConstructionStepper } from '../business/ConstructionStepper'
import {
  ACTIVE_PROJECTS,
  journeyOf,
  OPEN_DEMANDS,
  todosOf,
  upcomingOf,
  type Records,
} from '../business/journey'
import { formatAr, formatNumber, formatPercent, PROJECT_STATUS, statusOf } from '../business/labels'
import { useDemands, useProject, useProjects, useQuotes, useSimulations } from '../business/queries'
import { ProgressBar } from '../business/StatusBadge'
import type { ProjectSummary } from '../business/types'
import { ProjectCover } from '../projects/ProjectCover'
import { readMainProject, saveMainProject } from './mainProject'
import { SpaceRow, SpaceSection, TodoList } from './SpaceParts'

function Welcome() {
  return (
    <section className="atelier-welcome">
      <RecordHouse
        card
        interactive
        record={{ ...preset(defaultPlan, 'Analamanga'), house_model: defaultPlan.name }}
        className="h-64 w-full sm:h-96"
      />
      <h2 className="text-title1 sm:text-large mt-8 font-semibold tracking-tight">
        Votre future maison commence ici.
      </h2>
      <p className="text-body text-label-2 mt-3 max-w-md">
        Choisissez un modèle ou donnez vos dimensions. Vous aurez une idée du prix.
      </p>
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <Link to="/simulation" className={buttonClass('primary', 'lg', 'max-sm:w-full')}>
          Commencer une simulation
        </Link>
        <Link to="/#modeles" className={buttonClass('plain', 'lg')}>
          Voir les modèles
        </Link>
      </div>
    </section>
  )
}

function MainProject({
  project,
  others,
  onSelect,
}: {
  project: ProjectSummary
  others: ProjectSummary[]
  onSelect: (id: string) => void
}) {
  // Seul un dépassement mérite d'être signalé ici.
  const gap = project.contract_gap_days ?? 0
  const late = gap > 0 ? `${gap} jour${gap > 1 ? 's' : ''} après la date du contrat` : null
  const facts = [
    project.status === 'en_cours' ? null : statusOf(PROJECT_STATUS, project.status).label,
    project.current_stage,
    project.planned_end_date && project.status !== 'termine'
      ? `fin prévue le ${formatDate(project.planned_end_date)}`
      : null,
  ].filter(Boolean)
  return (
    <section aria-label="Mon projet">
      {others.length > 1 ? (
        <SelectControl
          aria-label="Projet affiché"
          value={project.id}
          onChange={(e) => onSelect(e.target.value)}
          className="mb-3 w-fit max-w-full"
        >
          {others.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} · {p.reference}
            </option>
          ))}
        </SelectControl>
      ) : null}
      <div className="overflow-hidden rounded-3xl">
        <ProjectCover interactive project={project} className="h-64 w-full sm:h-96" />
      </div>
      <div className="mt-6 flex items-baseline justify-between gap-6">
        <h2 className="text-title2 sm:text-title1 min-w-0 font-semibold tracking-tight wrap-anywhere">
          {project.name}
        </h2>
        <p className="text-title2 sm:text-title1 shrink-0 font-semibold tabular-nums">
          {formatPercent(project.progress)}
        </p>
      </div>
      <div className="mt-3">
        <ProgressBar value={project.progress} label={`Avancement de ${project.name}`} />
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
        <p className="text-body text-label-2 min-w-0">
          {facts.join(' · ')}
          {late ? <span className="text-danger block">{late}</span> : null}
        </p>
        <Link to={`/projets/${project.id}`} className={buttonClass('secondary', 'md', 'max-sm:w-full')}>
          Voir le projet
        </Link>
      </div>
    </section>
  )
}

function Dashboard({ records }: { records: Records }) {
  const { simulations, demands, projects } = records
  const active = projects.filter((p) => ACTIVE_PROJECTS.includes(p.status))
  const [preferred, setPreferred] = useState(readMainProject)
  const main =
    active.find((p) => p.id === preferred) ??
    [...active].sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at))[0]
  const detail = useProject(main?.id ?? null)
  // Une seule étape du dossier à la fois : le chantier, sinon la demande, sinon la simulation.
  const followed = main ? undefined : (demands.find((d) => OPEN_DEMANDS.includes(d.status)) ?? demands[0])
  const last = main || followed ? undefined : simulations[0]
  const todos = todosOf(records)
  // Les dates déjà lisibles plus haut (devis à examiner, fin du projet affiché) ne sont pas répétées.
  const events = upcomingOf(records, todayIso(), new Date(), detail.data)
    .filter((e) => !e.key.startsWith('devis-') && e.key !== `fin-${main?.id ?? ''}`)
    .slice(0, 3)
  return (
    <>
      <TodoList todos={todos} />
      {main ? (
        <MainProject
          project={main}
          others={active}
          onSelect={(id) => {
            saveMainProject(id)
            setPreferred(id)
          }}
        />
      ) : null}
      {followed ? (
        <section aria-label="Ma demande">
          <h2 className="text-title3 mb-6 font-semibold tracking-tight wrap-anywhere">
            <Link to={`/demandes/${followed.id}`} className="hover:underline">
              {followed.title}
            </Link>
          </h2>
          <ConstructionStepper
            label={`Parcours de ${followed.title}`}
            steps={journeyOf(
              followed,
              simulations.some((s) => s.demands.some((d) => d.id === followed.id)),
              projects.find((p) => p.request_id === followed.id),
            )}
          />
        </section>
      ) : null}
      {last ? (
        <section aria-label="Ma dernière simulation">
          <div className="overflow-hidden rounded-3xl">
            <RecordHouse card interactive record={last} className="h-64 w-full sm:h-96" />
          </div>
          <div className="mt-6 flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
            <div className="min-w-0">
              <h2 className="text-title2 font-semibold tracking-tight wrap-anywhere">
                {last.label ?? `Maison de ${formatNumber(last.surface)} m²`}
              </h2>
              <p className="text-body text-label-2 mt-1">{formatAr(last.estimate.cost)} estimés</p>
            </div>
            <Link to={`/simulations/${last.id}`} className={buttonClass('secondary', 'md', 'max-sm:w-full')}>
              Voir la simulation
            </Link>
          </div>
        </section>
      ) : null}
      {events.length ? (
        <SpaceSection title="Prochaines dates">
          <ul>
            {events.map((e) => (
              <SpaceRow key={e.key} to={e.to} title={e.type} detail={e.subject} value={e.when} />
            ))}
          </ul>
        </SpaceSection>
      ) : null}
    </>
  )
}

/** Accueil du client : ce qu'il doit décider, puis où en est son projet. */
export function ClientDashboard({ firstName, notice }: { firstName: string; notice: ReactNode }) {
  const { can } = useAuth()
  // Un rôle restreint ne voit que ses rubriques : les autres listes ne sont pas demandées.
  const access = {
    simulations: can('simulations.run'),
    demands: can('demands.read_own'),
    quotes: can('quotes.read_own'),
    projects: can('projects.read_own'),
  }
  const simulations = useSimulations(access.simulations)
  const demands = useDemands('', access.demands)
  const quotes = useQuotes(access.quotes)
  const projects = useProjects(access.projects)
  const queries = [
    ...(access.simulations ? [simulations] : []),
    ...(access.demands ? [demands] : []),
    ...(access.quotes ? [quotes] : []),
    ...(access.projects ? [projects] : []),
  ]
  const failed = queries.find((q) => q.isError)
  const empty = queries.every((q) => q.data?.length === 0)
  return (
    <>
      <PageHeader
        title={`Bonjour, ${firstName}`}
        actions={
          empty ? null : (
            <>
              {access.simulations ? (
                <Link to="/simulation" className={buttonClass('plain')}>
                  Nouvelle simulation
                </Link>
              ) : null}
              {can('demands.create') ? (
                <Link to="/demandes/nouvelle" className={buttonClass('plain')}>
                  Nouvelle demande
                </Link>
              ) : null}
            </>
          )
        }
      />
      {failed ? (
        <ErrorState
          error={failed.error}
          onRetry={() => queries.forEach((q) => (q.isError ? void q.refetch() : undefined))}
        />
      ) : queries.some((q) => q.isPending) ? (
        <PageSkeleton />
      ) : empty ? (
        <Welcome />
      ) : (
        <Dashboard
          records={{
            simulations: simulations.data ?? [],
            demands: demands.data ?? [],
            quotes: quotes.data ?? [],
            projects: projects.data ?? [],
          }}
        />
      )}
      {notice}
    </>
  )
}
