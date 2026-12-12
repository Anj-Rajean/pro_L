import { buildRows, dayOf, isoOf } from '../../planning/model'
import type { CriticalTask, Material, Person, ProjectDetail, Task } from '../../business/types'

/*
 * Projet fictif de la démonstration. Il passe par les vues réelles du planning, sans appel au
 * serveur : les dates et les marges sont calculées ici avec la même méthode (chemin critique).
 */

const START = dayOf('2027-06-07') // Lundi ; aucun jour férié en semaine sur la période.
export const DEMO_TODAY = dayOf('2027-07-26')

/** Date du n-ième jour ouvré depuis le début. */
const workday = (n: number): number => START + Math.floor(n / 5) * 7 + (n % 5)

const STAGES = ['Préparation', 'Fondations', 'Gros œuvre', 'Second œuvre', 'Finitions', 'Réception']

type Def = [
  id: string,
  stage: number,
  name: string,
  days: number,
  after: string[],
  progress?: number,
  parent?: string,
]
/** Tâches élémentaires, dans un ordre compatible avec leurs dépendances. */
const DEFS: Def[] = [
  ['installation', 1, 'Installation de chantier', 3, [], 100],
  ['terrassement', 1, 'Implantation et terrassement', 5, ['installation'], 100],
  ['fouilles', 2, 'Fouilles', 5, ['terrassement'], 100],
  ['semelles', 2, 'Semelles', 7, ['fouilles'], 100],
  ['soubassement', 2, 'Soubassement', 4, ['semelles'], 100],
  ['murs-rdc', 3, 'Murs du rez-de-chaussée', 9, ['soubassement'], 100, 'murs'],
  ['murs-etage', 3, 'Murs de l’étage', 6, ['murs-rdc'], 40, 'murs'],
  ['chainages', 3, 'Chaînages et linteaux', 6, ['murs-etage']],
  ['charpente', 3, 'Charpente', 6, ['chainages']],
  ['couverture', 3, 'Couverture', 5, ['charpente']],
  ['electricite', 4, 'Électricité', 8, ['couverture']],
  ['plomberie', 4, 'Plomberie', 7, ['couverture']],
  ['menuiseries', 4, 'Menuiseries', 6, ['couverture']],
  ['enduits', 5, 'Enduits', 8, ['electricite', 'plomberie']],
  ['carrelage', 5, 'Carrelage', 6, ['enduits']],
  ['peinture', 5, 'Peinture', 7, ['enduits', 'menuiseries']],
  ['nettoyage', 6, 'Nettoyage et vérifications', 2, ['carrelage', 'peinture']],
  ['reception', 6, 'Réception', 0, ['nettoyage']],
]

const early = new Map<string, number>()
for (const [id, , , , after] of DEFS)
  early.set(
    id,
    Math.max(0, ...after.map((dep) => (early.get(dep) ?? 0) + (DEFS.find((d) => d[0] === dep)?.[3] ?? 0))),
  )
const total = Math.max(...DEFS.map(([id, , , days]) => (early.get(id) ?? 0) + days))
const late = new Map<string, number>()
for (const [id, , , days] of [...DEFS].reverse()) {
  const next = DEFS.filter((d) => d[4].includes(id))
  late.set(id, Math.min(total, ...next.map((d) => late.get(d[0]) ?? total)) - days)
}

/** Premier et dernier jour d'une tâche ; un jalon tient sur le jour où il est atteint. */
const dates = (id: string, days: number) => {
  const first = early.get(id) ?? 0
  return days
    ? { start_date: isoOf(workday(first)), end_date: isoOf(workday(first + days - 1)) }
    : { start_date: isoOf(workday(first - 1)), end_date: isoOf(workday(first - 1)) }
}

export const DEMO_CRITICAL: CriticalTask[] = DEFS.map(([id, , name, days]) => {
  const start = early.get(id) ?? 0
  const latest = late.get(id) ?? start
  const next = DEFS.filter((d) => d[4].includes(id)).map((d) => early.get(d[0]) ?? total)
  return {
    id,
    name,
    duration_days: days,
    early_start: start,
    early_finish: start + days,
    late_start: latest,
    late_finish: latest + days,
    total_float: latest - start,
    free_float: Math.min(total, ...next) - start - days,
    critical: latest === start,
    ...dates(id, days),
  }
})

const task = (fields: Partial<Task> & Pick<Task, 'id' | 'stage_id' | 'name' | 'position'>): Task => ({
  parent_id: null,
  description: null,
  start_date: null,
  end_date: null,
  duration_days: null,
  planned_workers: null,
  progress: 0,
  status: 'a_faire',
  depends_on: [],
  priority: 'normale',
  actual_start_date: null,
  actual_end_date: null,
  has_children: false,
  is_late: false,
  photo_count: 0,
  ...fields,
})

const tasks: Task[] = DEFS.map(([id, stage, name, days, depends_on, progress = 0, parent], i) => {
  const planned = dates(id, days)
  return task({
    id,
    stage_id: `e${stage}`,
    name,
    position: i + 1,
    parent_id: parent ?? null,
    duration_days: days,
    progress,
    depends_on,
    status: progress === 100 ? 'terminee' : progress ? 'en_cours' : 'a_faire',
    priority: id === 'murs-etage' ? 'elevee' : 'normale',
    actual_start_date: progress ? planned.start_date : null,
    actual_end_date: progress === 100 ? planned.end_date : null,
    ...planned,
  })
})
tasks.push(
  task({
    id: 'murs',
    stage_id: 'e3',
    name: 'Élévation des murs',
    position: 6,
    progress: 70,
    status: 'en_cours',
    has_children: true,
  }),
)

const person = (id: string, first_name: string): Person => ({
  id,
  first_name,
  last_name: '(exemple)',
  email: '',
  phone: null,
})

export const DEMO_MATERIALS: { name: string; unit: string; planned: number; used: number }[] = [
  { name: 'Ciment', unit: 'kg', planned: 1000, used: 750 },
  { name: 'Acier', unit: 'kg', planned: 500, used: 300 },
  { name: 'Sable', unit: 'm³', planned: 12, used: 8 },
  { name: 'Briques', unit: 'unités', planned: 2500, used: 1800 },
  { name: 'Gravillons', unit: 'm³', planned: 10, used: 11 },
]

const mean = (values: number[]) => Math.round(values.reduce((a, b) => a + b, 0) / (values.length || 1))
const roots = tasks.filter((t) => t.parent_id === null)

export const DEMO_PROJECT: ProjectDetail = {
  id: 'demonstration',
  reference: 'EXEMPLE',
  name: 'Maison de démonstration',
  status: 'en_cours',
  progress: mean(roots.map((t) => t.progress)),
  budget: 90_000_000,
  start_date: isoOf(START),
  planned_end_date: isoOf(workday(total - 1)),
  client: person('client', 'Client'),
  engineer: person('ingenieur', 'Ingénieur'),
  created_at: '2027-05-31T08:00:00Z',
  request_id: '',
  quote_id: '',
  city: 'Antananarivo',
  surface: 110,
  levels: 1,
  construction_type: 'maconnerie_briques',
  roof_type: 'tole',
  finish_level: 'standard',
  land_area: null,
  current_stage: null,
  late_tasks: 0,
  cover_photo_id: null,
  last_activity_at: '2027-05-31T08:00:00Z',
  actual_start_date: isoOf(START),
  actual_end_date: null,
  reception_validated_at: null,
  reception_note: null,
  closed_at: null,
  stages: STAGES.map((name, i) => ({
    id: `e${i + 1}`,
    name,
    position: i + 1,
    progress: mean(roots.filter((t) => t.stage_id === `e${i + 1}`).map((t) => t.progress)),
  })),
  tasks,
  materials: [] as Material[],
  materials_planned_cost: 0,
  materials_used_cost: 0,
  predictions: [],
  warnings: [],
  can_manage: false,
  can_receive: false,
  can_close: false,
  can_reopen: false,
}

export const DEMO_ROWS = buildRows(DEMO_PROJECT, DEMO_CRITICAL)
export const DEMO_TOTAL_DAYS = total

/** Étapes résumées pour les petits diagrammes : début et durée en % du projet. */
export const DEMO_BARS = DEMO_PROJECT.stages.map((stage, i) => {
  const own = DEFS.filter((d) => d[1] === i + 1)
  const start = Math.min(...own.map(([id]) => early.get(id) ?? 0))
  const end = Math.max(...own.map(([id, , , days]) => (early.get(id) ?? 0) + days))
  return { name: stage.name, start: (start / total) * 100, length: ((end - start) / total) * 100 }
})
