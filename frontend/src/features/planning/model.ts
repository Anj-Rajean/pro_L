import { fold } from '@/lib/text'

import { PRIORITY, statusOf, TASK_STATUS } from '../business/labels'
import type { CriticalTask, ProjectDetail, Stage, Task } from '../business/types'
import type { PlanningAction } from '../projects/PlanningDialogs'
import { taskTree } from '../projects/taskTree'

// --- Jours entiers (nombre de jours depuis 1970, sans fuseau) ---------------------------------

const DAY = 86_400_000
export const dayOf = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY)
export const isoOf = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10)
/** 0 = lundi … 6 = dimanche. */
export const weekday = (day: number): number => (((day + 3) % 7) + 7) % 7
const short = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const month = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const shortDay = (day: number): string => short.format(day * DAY)
export const monthLabel = (day: number): string => month.format(day * DAY)
export const firstOfMonth = (day: number, shift = 0): number => {
  const d = new Date(day * DAY)
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + shift, 1) / DAY
}
/** Jour suivant ou précédent en sautant les week-ends (le serveur gère les jours fériés). */
export const stepDay = (day: number, step: 1 | -1): number => {
  let next = day + step
  while (weekday(next) > 4) next += step
  return next
}

// --- Lignes du planning -----------------------------------------------------------------------

export interface Row {
  task: Task
  stage: Stage
  depth: number
  /** Dates affichées : celles des sous-tâches pour une tâche découpée. */
  start: number | null
  end: number | null
  critical: CriticalTask | undefined
  isCritical: boolean
  milestone: boolean
  /** Ligne comptée par les vues à plat : tâche élémentaire, ou tâche principale si les sous-tâches sont masquées. */
  unit: boolean
}

export interface ViewProps {
  project: ProjectDetail
  rows: Row[]
  today: number
  onOpen: (task: Task) => void
  /** Tâche dont la fiche est ouverte : un jalon sélectionné prend le jaune du casque. */
  selectedId?: string | null
  onAction: (action: PlanningAction) => void
  criticalTasks?: CriticalTask[] | undefined
  onDelay?: ((stage: Stage, task: Task) => void) | undefined
  /** Gantt : s'ouvrir sur le début du projet plutôt que sur aujourd'hui. */
  fromStart?: boolean
}

export function buildRows(project: ProjectDetail, critical: CriticalTask[], hideSubtasks = false): Row[] {
  const byId = new Map(critical.map((c) => [c.id, c]))
  const children = new Map<string, Task[]>()
  for (const t of project.tasks)
    if (t.parent_id) children.set(t.parent_id, [...(children.get(t.parent_id) ?? []), t])
  const leaves = (t: Task): Task[] =>
    (children.get(t.id) ?? []).flatMap(leaves).concat(t.has_children ? [] : t)
  return project.stages.flatMap((stage) =>
    taskTree(project.tasks, stage.id).map(({ task, depth }) => {
      const parts = leaves(task)
      const starts = parts.flatMap((t) => (t.start_date ? dayOf(t.start_date) : []))
      const ends = parts.flatMap((t) => (t.end_date ? dayOf(t.end_date) : []))
      const start = starts.length ? Math.min(...starts) : null
      return {
        task,
        stage,
        depth,
        start,
        // Une tâche sans fin saisie tient sur son jour de début.
        end: start === null ? null : Math.max(start, ...ends),
        critical: byId.get(task.id),
        isCritical: parts.some((t) => byId.get(t.id)?.critical),
        milestone: !task.has_children && task.duration_days === 0,
        unit: hideSubtasks ? task.parent_id === null : !task.has_children,
      }
    }),
  )
}

// --- Filtres (conservés dans l'adresse de la page) --------------------------------------------

export const FILTER_KEYS = [
  'q',
  'etape',
  'statut',
  'priorite',
  'du',
  'au',
  'critiques',
  'retard',
  'sous',
  'finies',
] as const

export function matches(row: Row, params: URLSearchParams): boolean {
  const { task } = row
  const is = (key: string, value: string) => !params.get(key) || params.get(key) === value
  const from = params.get('du')
  const to = params.get('au')
  return (
    fold(`${task.name} ${row.stage.name}`).includes(fold(params.get('q')?.trim() ?? '')) &&
    is('etape', row.stage.id) &&
    is('statut', task.status) &&
    is('priorite', task.priority) &&
    (!from || (row.end !== null && row.end >= dayOf(from))) &&
    (!to || (row.start !== null && row.start <= dayOf(to))) &&
    (!params.get('critiques') || row.isCritical) &&
    (!params.get('retard') || task.is_late) &&
    (params.get('sous') !== '0' || task.parent_id === null) &&
    (params.get('finies') !== '0' || task.status !== 'terminee')
  )
}

/** Lignes retenues, avec leurs tâches parentes pour garder la hiérarchie lisible. */
export function withAncestors(rows: Row[], kept: Row[]): Row[] {
  const byId = new Map(rows.map((r) => [r.task.id, r]))
  const ids = new Set<string>()
  for (const row of kept) {
    let current: Row | undefined = row
    while (current && !ids.has(current.task.id)) {
      ids.add(current.task.id)
      current = current.task.parent_id ? byId.get(current.task.parent_id) : undefined
    }
  }
  return rows.filter((r) => ids.has(r.task.id))
}

// --- Indicateurs ------------------------------------------------------------------------------

/** Avancement attendu aujourd'hui (%) : part du temps prévu déjà écoulée, pondérée par la durée. */
export function expectedProgress(rows: Row[], today: number, stage = false): number | null {
  let total = 0
  let elapsed = 0
  for (const { start, end, task } of rows) {
    const weight = stage ? task.duration_days : (task.baseline_days ?? task.duration_days)
    if (
      start === null ||
      end === null ||
      !weight ||
      task.archive_reason ||
      task.has_children ||
      (!stage && task.work_kind && task.work_kind !== 'work')
    )
      continue
    const length = end - start + 1
    total += weight
    elapsed += weight * Math.max(0, Math.min(1, (today - start) / length))
  }
  return total ? (elapsed / total) * 100 : null
}

/** Avancement réel pondéré de la même façon, pour comparer ce qui est comparable. */
export function actualProgress(rows: Row[], stage = false): number | null {
  let total = 0
  let done = 0
  for (const { task } of rows) {
    const weight = stage ? task.duration_days : (task.baseline_days ?? task.duration_days)
    if (
      !weight ||
      task.archive_reason ||
      task.has_children ||
      (!stage && task.work_kind && task.work_kind !== 'work')
    )
      continue
    total += weight
    done += (weight * task.progress) / 100
  }
  return total ? (done / total) * 100 : null
}

/** Écart en jours entre la fin réelle (ou aujourd'hui si en retard) et la fin prévue. */
export function endGap(row: Row, today: number): number | null {
  if (row.end === null) return null
  if (row.task.actual_end_date) return dayOf(row.task.actual_end_date) - row.end
  return row.task.is_late ? today - row.end : null
}

// --- Réseau PERT ------------------------------------------------------------------------------

/** Dépendances entre tâches élémentaires : un regroupement est remplacé par ses sous-tâches. */
export function leafEdges(tasks: Task[]): { from: string; to: string }[] {
  const byId = new Map(tasks.map((t) => [t.id, t]))
  const leavesOf = (id: string): string[] => {
    const kids = tasks.filter((t) => t.parent_id === id)
    return kids.length ? kids.flatMap((k) => leavesOf(k.id)) : [id]
  }
  const edges = new Map<string, { from: string; to: string }>()
  for (const leaf of tasks.filter((t) => !t.has_children)) {
    let current: Task | undefined = leaf
    while (current) {
      for (const dep of current.depends_on)
        for (const from of leavesOf(dep)) edges.set(`${from}>${leaf.id}`, { from, to: leaf.id })
      current = current.parent_id ? byId.get(current.parent_id) : undefined
    }
  }
  return [...edges.values()]
}

/** Colonne (rang dans le réseau) et ligne de chaque tâche. */
export function pertLayout(
  ids: string[],
  edges: { from: string; to: string }[],
): Map<string, { col: number; row: number }> {
  const known = new Set(ids)
  const before = new Map<string, string[]>()
  for (const { from, to } of edges)
    if (known.has(from) && known.has(to)) before.set(to, [...(before.get(to) ?? []), from])
  const cols = new Map<string, number>()
  const rank = (id: string, seen: Set<string>): number => {
    const done = cols.get(id)
    if (done !== undefined) return done
    if (seen.has(id)) return 0 // cycle : refusé par le serveur, on évite seulement de boucler
    const next = new Set(seen).add(id)
    const col = Math.max(-1, ...(before.get(id) ?? []).map((p) => rank(p, next))) + 1
    cols.set(id, col)
    return col
  }
  ids.forEach((id) => rank(id, new Set()))
  const out = new Map<string, { col: number; row: number }>()
  const last = Math.max(-1, ...cols.values())
  for (let col = 0; col <= last; col++) {
    // À hauteur moyenne des tâches préalables : les flèches se croisent moins.
    const height = (id: string) => {
      const rows = (before.get(id) ?? []).map((p) => out.get(p)?.row ?? 0)
      return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : 0
    }
    ids
      .filter((id) => cols.get(id) === col)
      .sort((a, b) => height(a) - height(b))
      .forEach((id, row) => out.set(id, { col, row }))
  }
  return out
}

// --- Export -----------------------------------------------------------------------------------

const cell = (value: string | number | null): string => {
  let text = value === null ? '' : typeof value === 'number' ? String(value).replace('.', ',') : value
  // Un texte qui commence par = + - @ serait exécuté comme une formule par le tableur.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`
  return /[";\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

export function toCsv(project: ProjectDetail, rows: Row[]): string {
  const names = new Map(project.tasks.map((t) => [t.id, t.name]))
  const lines: (string | number | null)[][] = [
    [
      'Étape',
      'Tâche',
      'Tâche parente',
      'Statut',
      'Priorité',
      'Début prévu',
      'Fin prévue',
      'Durée (j ouvrés)',
      'Début réel',
      'Fin réelle',
      'Avancement (%)',
      'Critique',
      'Marge totale (j)',
      'Marge libre (j)',
      'Après',
    ],
    ...rows.map((r) => [
      r.stage.name,
      r.task.name,
      r.task.parent_id ? (names.get(r.task.parent_id) ?? null) : null,
      statusOf(TASK_STATUS, r.task.status).label,
      statusOf(PRIORITY, r.task.priority).label,
      r.start === null ? null : isoOf(r.start),
      r.end === null ? null : isoOf(r.end),
      r.task.has_children ? null : r.task.duration_days,
      r.task.actual_start_date,
      r.task.actual_end_date,
      r.task.progress,
      r.isCritical ? 'Oui' : 'Non',
      r.critical?.total_float ?? null,
      r.critical?.free_float ?? null,
      r.task.depends_on.map((id) => names.get(id) ?? '').join(', '),
    ]),
  ]
  // BOM et point-virgule : ouverture directe et accents corrects dans un tableur en français.
  return `${String.fromCharCode(0xfeff)}${lines.map((line) => line.map(cell).join(';')).join('\r\n')}\r\n`
}
