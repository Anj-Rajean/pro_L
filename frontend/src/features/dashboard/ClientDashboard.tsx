import { defaultPlan, preset } from '../architecture/models'
import { ArrowRight, CalendarDays, Calculator, ClipboardList, FileText, HardHat } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'

import { buttonClass } from '@/components/ui/Button'
import { cardHover } from '@/components/ui/card'
import { MetricCard, MetricGrid } from '@/components/ui/MetricCard'
import { Card, PageHeader, SettingsSection } from '@/components/ui/Settings'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { ToolbarSelect } from '@/components/ui/Toolbar'
import { NotificationItem } from '@/features/notifications/NotificationItem'
import { useNotifications } from '@/features/notifications/queries'
import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'
import { formatDate, formatRelative, today as todayIso } from '@/lib/format'
import { RecordHouse } from '../architecture/RecordHouse'

import { ConstructionStepper } from '../business/ConstructionStepper'
import {
  contractGap,
  ACTIVE_PROJECTS,
  awaitsAnswer,
  journeyOf,
  milestonesOf,
  OPEN_DEMANDS,
  todosOf,
  upcomingOf,
  type Records,
} from '../business/journey'
import { formatAr, formatNumber, formatPercent, PROJECT_STATUS } from '../business/labels'
import { useDemands, useProject, useProjects, useQuotes, useSimulations } from '../business/queries'
import { ProgressBar, StatusBadge } from '../business/StatusBadge'
import type { ProjectDetail, ProjectSummary } from '../business/types'
import { ProjectCover } from '../projects/ProjectCover'
import { readMainProject, saveMainProject } from './mainProject'

const START_STEPS = [
  ['Simulez votre projet', 'Obtenez une première estimation du coût et de la durée.'],
  ['Soumettez une demande', 'Un ingénieur étudie votre terrain et prépare un devis.'],
  ['Suivez votre construction', 'Planning, avancement et photos du chantier au même endroit.'],
] as const

function Welcome() {
  return (
    <Card className="atelier-welcome">
      <div className="grid items-center gap-5 lg:grid-cols-2">
        <div className="sm:p-4">
          <h2 className="text-[clamp(1.875rem,3.3vw,3rem)] leading-[1.12] font-semibold tracking-tight">
            Votre future maison commence ici.
          </h2>
          <p className="text-body text-label-2 mt-4 max-w-md leading-relaxed">
            Choisissez une maison ou partez de vos dimensions pour estimer le coût des travaux.
          </p>
          <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-1">
            <Link to="/simulation" className={buttonClass('primary', 'md')}>
              Commencer une simulation
            </Link>
            <Link
              to="/#modeles"
              className="text-accent-hover inline-flex min-h-11 items-center gap-1 text-sm font-medium hover:underline"
            >
              Voir les modèles <ArrowRight aria-hidden className="size-4" />
            </Link>
          </div>
        </div>
        <RecordHouse
          card
          interactive
          record={{ ...preset(defaultPlan, 'Analamanga'), house_model: defaultPlan.name }}
          className="bg-surface-2 h-56 w-full rounded-2xl sm:h-80"
        />
      </div>
      <ol className="border-separator mt-6 grid gap-6 border-t pt-6 sm:mx-4 sm:mb-4 md:grid-cols-3">
        {START_STEPS.map(([title, text], index) => (
          <li key={title} className="flex gap-3">
            <span className="text-accent text-footnote mt-0.5 font-medium tabular-nums" aria-hidden>
              0{index + 1}
            </span>
            <div>
              <h3 className="text-headline font-semibold">{title}</h3>
              <p className="text-label-2 mt-1 text-sm leading-relaxed">{text}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  )
}

function MainProject({
  project,
  detail,
  others,
  onSelect,
}: {
  project: ProjectSummary
  detail: ProjectDetail | undefined
  others: ProjectSummary[]
  onSelect: (id: string) => void
}) {
  const milestone = detail ? milestonesOf(detail, todayIso())[0] : undefined
  const facts: [string, string][] = [
    [
      'Étape actuelle',
      project.current_stage ?? (project.progress >= 100 ? 'Travaux achevés' : 'Non planifiée'),
    ],
    ['Fin prévisionnelle', formatDate(project.planned_end_date)],
    ...(project.contract_end_date
      ? [
          [
            'Échéance contractuelle',
            [formatDate(project.contract_end_date), contractGap(project)].filter(Boolean).join(' · '),
          ] as [string, string],
        ]
      : []),
    ['Budget du devis', formatAr(project.budget)],
    ['Ingénieur', `${project.engineer.first_name} ${project.engineer.last_name}`],
    ['Prochain jalon', milestone ? `${milestone.name}, ${formatDate(milestone.start_date)}` : 'Aucun'],
    ['Dernière mise à jour', formatRelative(project.last_activity_at)],
  ]
  return (
    <SettingsSection title="Mon projet principal">
      {others.length > 1 ? (
        <div className="border-separator border-b p-3">
          <ToolbarSelect
            label="Projet affiché"
            value={project.id}
            onChange={onSelect}
            options={others.map((p) => ({ value: p.id, label: `${p.reference} · ${p.name}` }))}
          />
        </div>
      ) : null}
      <div className="grid md:grid-cols-[2fr_3fr]">
        <ProjectCover interactive project={project} className="h-64 w-full md:h-full md:min-h-72" />
        <div className="flex min-w-0 flex-col gap-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0">
              <h3 className="text-title3 font-semibold break-words">{project.name}</h3>
              <p className="text-footnote text-label-2">
                {project.reference} · {project.city}
              </p>
            </div>
            <StatusBadge map={PROJECT_STATUS} status={project.status} />
          </div>
          <div className="flex items-center gap-3">
            <ProgressBar value={project.progress} label={`Avancement de ${project.name}`} />
            <span className="font-semibold whitespace-nowrap tabular-nums">
              {formatPercent(project.progress)}
            </span>
          </div>
          <dl className="grid gap-x-5 gap-y-4 sm:grid-cols-2">
            {facts.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-footnote text-label-2">{label}</dt>
                <dd className="text-body mt-0.5 font-medium break-words tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-auto flex flex-wrap gap-2">
            <Link to={`/projets/${project.id}`} className={buttonClass()}>
              Consulter le projet
            </Link>
            <Link to={`/projets/${project.id}/planning`} className={buttonClass('secondary')}>
              Planning
            </Link>
            {project.cover_photo_id ? (
              <Link to={`/projets/${project.id}/photos`} className={buttonClass('secondary')}>
                Photos
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </SettingsSection>
  )
}

function Dashboard({ records, access }: { records: Records; access: Record<keyof Records, boolean> }) {
  const { simulations, demands, quotes, projects } = records
  const active = projects.filter((p) => ACTIVE_PROJECTS.includes(p.status))
  const [preferred, setPreferred] = useState(readMainProject)
  const main =
    active.find((p) => p.id === preferred) ??
    [...active].sort((a, b) => b.last_activity_at.localeCompare(a.last_activity_at))[0]
  const detail = useProject(main?.id ?? null)
  const activity = useNotifications(1, 5)

  const openDemands = demands.filter((d) => OPEN_DEMANDS.includes(d.status))
  const followed = main ? demands.find((d) => d.id === main.request_id) : (openDemands[0] ?? demands[0])
  const todos = todosOf(records)
  const events = upcomingOf(records, todayIso(), new Date(), detail.data).slice(0, 5)
  const last = simulations[0]
  const icon = 'size-4'
  return (
    <>
      <MetricGrid label="Mes dossiers">
        {access.simulations ? (
          <MetricCard
            label="Simulations"
            value={simulations.length}
            to="/simulations"
            icon={<Calculator className={icon} aria-hidden="true" />}
          />
        ) : null}
        {access.demands ? (
          <MetricCard
            label="Demandes en cours"
            value={openDemands.length}
            to="/demandes?statut=ouvertes"
            icon={<ClipboardList className={icon} aria-hidden="true" />}
          />
        ) : null}
        {access.quotes ? (
          <MetricCard
            label="Devis à examiner"
            value={quotes.filter(awaitsAnswer).length}
            to="/devis?statut=examiner"
            icon={<FileText className={icon} aria-hidden="true" />}
          />
        ) : null}
        {access.projects ? (
          <MetricCard
            label="Projets en cours"
            value={projects.filter((p) => p.status === 'en_cours').length}
            to="/projets?statut=en_cours"
            icon={<HardHat className={icon} aria-hidden="true" />}
          />
        ) : null}
      </MetricGrid>

      <div className="grid items-start gap-8 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-8 lg:col-span-2">
          {main ? (
            <MainProject
              project={main}
              detail={detail.data}
              others={active}
              onSelect={(id) => {
                saveMainProject(id)
                setPreferred(id)
              }}
            />
          ) : null}
          {followed ? (
            <SettingsSection
              padded
              title="Parcours de construction"
              description={`${followed.reference} · ${followed.title}`}
            >
              <ConstructionStepper
                label={`Parcours de ${followed.title}`}
                steps={journeyOf(
                  followed,
                  simulations.some((s) => s.demands.some((d) => d.id === followed.id)),
                  projects.find((p) => p.request_id === followed.id),
                )}
              />
            </SettingsSection>
          ) : null}
          <SettingsSection title="Activités récentes">
            {activity.isPending ? (
              <div className="p-5">
                <PageSkeleton />
              </div>
            ) : activity.isError ? (
              <ErrorState error={activity.error} onRetry={() => void activity.refetch()} />
            ) : activity.data.items.length ? (
              <>
                <ul className="divide-separator divide-y">
                  {activity.data.items.map((item) => (
                    <li key={item.id}>
                      <NotificationItem item={item} />
                    </li>
                  ))}
                </ul>
                {activity.data.total > activity.data.items.length ? (
                  <Link
                    to="/notifications"
                    className="border-separator text-accent flex min-h-11 items-center border-t px-5 font-semibold hover:underline"
                  >
                    Toute l’activité
                  </Link>
                ) : null}
              </>
            ) : (
              <p className="text-body text-label-2 p-5">Aucune activité pour le moment.</p>
            )}
          </SettingsSection>
        </div>

        <div className="flex min-w-0 flex-col gap-8 max-lg:order-first">
          <SettingsSection title="À faire">
            {todos.length ? (
              <ul className="divide-separator divide-y">
                {todos.map((todo) => (
                  <li key={todo.key} className="flex flex-col items-start gap-2 p-4 sm:p-5">
                    <p className="text-body font-semibold">{todo.title}</p>
                    <p className="text-footnote text-label-2">{todo.detail}</p>
                    <Link to={todo.to} className={buttonClass('primary', 'sm')}>
                      {todo.label}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body text-label-2 p-5">Aucune décision n’est attendue de votre part.</p>
            )}
          </SettingsSection>
          <SettingsSection title="Prochains événements">
            {events.length ? (
              <ul className="divide-separator divide-y">
                {events.map((event) => (
                  <li key={event.key}>
                    <Link to={event.to} className="hover:bg-fill/60 flex gap-3 p-4 sm:px-5">
                      <CalendarDays className="text-accent mt-0.5 size-4.5 shrink-0" aria-hidden="true" />
                      <span className="min-w-0">
                        <span className="text-body block font-semibold">{event.type}</span>
                        <span className="text-footnote text-label-2 block break-words">{event.subject}</span>
                        <span className="text-footnote text-label-2 block">{event.when}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body text-label-2 p-5">Aucune date à venir.</p>
            )}
          </SettingsSection>
          {last ? (
            <SettingsSection title="Dernière simulation" className="max-lg:hidden">
              <RecordHouse card interactive record={last} className="bg-surface-2 h-56 w-full" />
              <Link to={`/simulations/${last.id}`} className={cn('block', cardHover)}>
                <span className="flex items-center justify-between gap-3 p-4 sm:px-5">
                  <span className="min-w-0">
                    <span className="text-body block font-semibold break-words">
                      {last.label ?? 'Simulation sans nom'}
                    </span>
                    <span className="text-footnote text-label-2 block">
                      {formatNumber(last.surface)} m² · {formatAr(last.estimate.cost)} estimés
                    </span>
                  </span>
                  <ArrowRight className="text-label-3 size-5 shrink-0" aria-hidden="true" />
                </span>
              </Link>
            </SettingsSection>
          ) : null}
        </div>
      </div>
    </>
  )
}

/** Tableau de bord du client : où en est le projet, que faire, que se passe-t-il. */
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
                <Link to="/simulation" className={buttonClass('secondary')}>
                  Nouvelle simulation
                </Link>
              ) : null}
              {can('demands.create') ? (
                <Link to="/demandes/nouvelle" className={buttonClass()}>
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
          access={access}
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
