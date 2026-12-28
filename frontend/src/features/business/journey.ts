import { formatDate, formatDateTime } from '@/lib/format'

import type { DemandSummary, ProjectDetail, ProjectSummary, Quote, Simulation } from './types'

/** Dossiers du client : une simulation mène à une demande, puis à un devis et à un projet. */
export interface Records {
  simulations: Simulation[]
  demands: DemandSummary[]
  quotes: Quote[]
  projects: ProjectSummary[]
}

export const OPEN_DEMANDS = ['soumise', 'affectee', 'etude', 'faisable', 'devis']
export const ACTIVE_PROJECTS = ['planifie', 'en_cours', 'suspendu', 'termine']

export const awaitsAnswer = (q: Quote): boolean => q.status === 'envoye' && !q.is_expired

// --- Parcours d'un seul dossier ---------------------------------------------------------------

export type StepState = 'done' | 'current' | 'todo' | 'skipped' | 'stopped'
export interface Step {
  key: string
  label: string
  state: StepState
}

const LABELS = ['Simulation', 'Demande', 'Étude', 'Devis', 'Travaux', 'Réception'] as const

/** Rang de l'étape en cours selon l'état réel de la demande, puis du projet. */
function rank(demand: Pick<DemandSummary, 'status'>, project?: Pick<ProjectSummary, 'status'>): number {
  if (project) return { termine: 5, receptionne: 6, cloture: 6 }[project.status] ?? 4
  return { soumise: 1, annulee: 1, affectee: 2, etude: 2, non_faisable: 2, acceptee: 4 }[demand.status] ?? 3
}

export function journeyOf(
  demand: Pick<DemandSummary, 'status'>,
  hasSimulation: boolean,
  project?: Pick<ProjectSummary, 'status'>,
): Step[] {
  const current = rank(demand, project)
  const stopped = ['annulee', 'non_faisable'].includes(demand.status) || project?.status === 'annule'
  return LABELS.map((label, i) => ({
    key: label,
    label,
    state:
      i === 0
        ? hasSimulation
          ? 'done'
          : 'skipped'
        : i < current
          ? 'done'
          : i > current
            ? 'todo'
            : stopped
              ? 'stopped'
              : 'current',
  }))
}

// --- Suite à donner ---------------------------------------------------------------------------

export interface NextAction {
  label: string
  to: string
  /** Le client doit agir ; sinon il peut seulement consulter. */
  expected: boolean
}

/** Prochaine action sur une demande, selon son état et les dossiers qui en découlent. */
export function demandAction(
  demand: DemandSummary,
  records: Pick<Records, 'quotes' | 'projects'>,
): NextAction {
  const page = `/demandes/${demand.id}`
  const project = records.projects.find((p) => p.request_id === demand.id)
  if (project) return { label: 'Accéder au projet', to: `/projets/${project.id}`, expected: false }
  const quote = records.quotes.find((q) => q.request_id === demand.id && awaitsAnswer(q))
  if (quote) return { label: 'Examiner le devis', to: `/devis/${quote.id}`, expected: true }
  if (demand.status === 'non_faisable')
    return { label: 'Voir les conclusions', to: `${page}?onglet=etude`, expected: false }
  if (['affectee', 'etude'].includes(demand.status))
    return demand.visit_planned_at
      ? { label: 'Voir la visite', to: `${page}?onglet=visite`, expected: false }
      : { label: 'Voir le suivi', to: page, expected: false }
  return { label: 'Voir la demande', to: page, expected: false }
}

export interface Todo {
  key: string
  title: string
  detail: string
  label: string
  to: string
}

/** Décisions que seul le client peut prendre. */
export function todosOf({ quotes, projects }: Pick<Records, 'quotes' | 'projects'>): Todo[] {
  return [
    ...quotes.filter(awaitsAnswer).map((q) => ({
      key: q.id,
      title: q.version > 1 ? 'Votre devis a été revu' : 'Votre devis est prêt',
      detail: `${q.request_title} · valable jusqu’au ${formatDate(q.valid_until)}`,
      label: 'Examiner le devis',
      to: `/devis/${q.id}`,
    })),
    ...quotes
      .filter((q) => q.can_answer_amendment)
      .map((q) => ({
        key: `avenant-${q.id}`,
        title: 'Un avenant attend votre réponse',
        detail: q.request_title,
        label: 'Examiner l’avenant',
        to: `/devis/${q.id}`,
      })),
    ...projects
      .filter((p) => p.status === 'termine')
      .map((p) => ({
        key: p.id,
        title: 'Vos travaux sont terminés',
        detail: p.name,
        label: 'Voir la réception',
        to: `/projets/${p.id}/reception`,
      })),
  ]
}

/** Travail qui attend l'ingénieur : révisions, devis à finir, devis à établir, puis études. */
export function engineerTodosOf({ demands, quotes }: Pick<Records, 'demands' | 'quotes'>): Todo[] {
  const drafts = quotes.filter((q) => q.status === 'brouillon')
  const drafted = new Set(drafts.map((q) => q.request_id))
  const demandTodo = (d: DemandSummary, title: string, label: string, tab: string): Todo => ({
    key: d.id,
    title,
    detail: d.title,
    label,
    to: `/demandes/${d.id}?onglet=${tab}`,
  })
  return [
    ...quotes
      .filter((q) => q.status === 'revision_demandee' && !drafted.has(q.request_id))
      .map((q) => ({
        key: q.id,
        title: 'Le client demande une révision',
        detail: q.request_title,
        label: 'Lire ses remarques',
        to: `/devis/${q.id}`,
      })),
    ...drafts.map((q) => ({
      key: q.id,
      title: q.review_state === 'pret' ? 'Devis prêt à transmettre' : 'Devis à terminer',
      detail: q.request_title,
      label: 'Ouvrir le devis',
      to: `/devis/${q.id}`,
    })),
    ...demands
      .filter((d) => d.status === 'faisable' && !quotes.some((q) => q.request_id === d.id))
      .map((d) => demandTodo(d, 'Devis à établir', 'Établir le devis', 'devis')),
    ...demands
      .filter((d) => ['affectee', 'etude'].includes(d.status))
      .map((d) =>
        d.visit_planned_at
          ? {
              ...demandTodo(d, 'Étude à faire', 'Voir la visite', 'visite'),
              detail: `${d.title} · visite le ${formatDateTime(d.visit_planned_at)}`,
            }
          : demandTodo(d, 'Visite à programmer', 'Programmer la visite', 'visite'),
      ),
  ]
}

export interface UpcomingEvent {
  key: string
  /** Instant ou jour ISO, pour le tri. */
  at: string
  when: string
  type: string
  subject: string
  to: string
}

/** Prochaines dates connues ; les jalons viennent du projet affiché. */
export function upcomingOf(
  { demands, quotes, projects }: Pick<Records, 'demands' | 'quotes' | 'projects'>,
  today: string,
  now: Date,
  detail?: ProjectDetail,
): UpcomingEvent[] {
  const events: UpcomingEvent[] = []
  for (const d of demands)
    if (
      d.visit_planned_at &&
      ['affectee', 'etude'].includes(d.status) &&
      new Date(d.visit_planned_at).getTime() > now.getTime()
    )
      events.push({
        key: `visite-${d.id}`,
        at: d.visit_planned_at,
        when: formatDateTime(d.visit_planned_at),
        type: 'Visite technique',
        subject: d.title,
        to: `/demandes/${d.id}?onglet=visite`,
      })
  for (const q of quotes)
    if (awaitsAnswer(q) && q.valid_until)
      events.push({
        key: `devis-${q.id}`,
        at: q.valid_until,
        when: formatDate(q.valid_until),
        type: 'Fin de validité du devis',
        subject: q.request_title,
        to: `/devis/${q.id}`,
      })
  for (const m of detail ? milestonesOf(detail, today) : [])
    events.push({
      key: `jalon-${m.id}`,
      at: m.start_date ?? '',
      when: formatDate(m.start_date),
      type: 'Étape clé',
      subject: m.name,
      to: `/projets/${detail?.id ?? ''}/planning`,
    })
  for (const p of projects)
    if (
      ['planifie', 'en_cours', 'suspendu'].includes(p.status) &&
      p.planned_end_date &&
      p.planned_end_date >= today
    )
      events.push({
        key: `fin-${p.id}`,
        at: p.planned_end_date,
        when: formatDate(p.planned_end_date),
        type: 'Fin prévue des travaux',
        subject: p.name,
        to: `/projets/${p.id}`,
      })
  return events.sort((a, b) => a.at.slice(0, 10).localeCompare(b.at.slice(0, 10)))
}

/** Jalons à venir : tâches de durée nulle, datées et non terminées. */
export const milestonesOf = (project: ProjectDetail, today: string) =>
  project.tasks
    .filter(
      (t) =>
        !t.has_children &&
        !t.archive_reason &&
        t.duration_days === 0 &&
        t.status !== 'terminee' &&
        t.start_date !== null &&
        t.start_date >= today,
    )
    .sort((a, b) => (a.start_date ?? '').localeCompare(b.start_date ?? ''))

/** Écart entre la fin des travaux et l'échéance promise au client. */
export const contractGap = (project: Pick<ProjectSummary, 'contract_gap_days'>): string | null => {
  const days = project.contract_gap_days
  if (days == null) return null
  if (days === 0) return 'Échéance tenue'
  return days > 0 ? `${days} j de dépassement` : `${-days} j d’avance`
}
