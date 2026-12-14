import { http, HttpResponse, type RequestHandler } from 'msw'
import type { ReactElement } from 'react'
import type { RouteObject } from 'react-router'

import type {
  DemandDetail,
  Estimate,
  Person,
  ProjectDetail,
  Quote,
  Simulation,
  Task,
} from '@/features/business/types'
import type { SessionUser } from '@/lib/types'
import { RequireAuth } from '@/routes/guards'

import { authenticated, renderRoutes, sessionUser, setCsrfCookie } from './render'
import { server } from './server'

export const CLIENT_PERMS = [
  'simulations.run',
  'demands.create',
  'demands.read_own',
  'quotes.read_own',
  'quotes.respond',
  'projects.read_own',
  'projects.receive',
]
export const ENGINEER_PERMS = [
  'simulations.run',
  'demands.read_assigned',
  'studies.manage',
  'quotes.manage_assigned',
  'projects.read_assigned',
  'projects.manage_assigned',
  'tasks.create',
  'tasks.update',
  'predictions.validate',
]
export const SUPERVISOR_PERMS = ['projects.read_all', 'demands.assign', 'catalog.manage']

export const CLIENT_ID = 'u-client'
export const ENGINEER_ID = 'u-engineer'

export function clientUser(): SessionUser {
  return sessionUser({ id: CLIENT_ID, permissions: CLIENT_PERMS })
}
export function engineerUser(): SessionUser {
  return sessionUser({
    id: ENGINEER_ID,
    first_name: 'Hery',
    last_name: 'Rabe',
    role_kind: 'ENGINEER',
    role_code: 'ENGINEER',
    role_name: 'Ingénieur',
    permissions: ENGINEER_PERMS,
    mfa_enabled: true,
  })
}
export function adminUser(): SessionUser {
  return sessionUser({
    id: 'u-admin',
    role_kind: 'ADMIN',
    role_code: 'ADMIN',
    role_name: 'Administrateur',
    permissions: SUPERVISOR_PERMS,
    mfa_enabled: true,
  })
}

/** Rendu authentifié d'une route ; `routes` permet de vérifier les navigations. */
export function renderAs(
  user: SessionUser,
  path: string,
  pattern: string,
  element: ReactElement,
  handlers: RequestHandler[] = [],
  extraRoutes: { path: string; element: ReactElement }[] = [],
) {
  return renderRoutesAs(user, path, [{ path: pattern, element }, ...extraRoutes], handlers)
}

/** Comme `renderAs`, avec un arbre de routes complet (onglets d'un projet). */
export function renderRoutesAs(
  user: SessionUser,
  path: string,
  children: RouteObject[],
  handlers: RequestHandler[] = [],
) {
  setCsrfCookie()
  server.use(
    http.post('/api/v1/auth/refresh', () => HttpResponse.json(authenticated(user))),
    ...handlers,
    // Versions et dossiers liés, lus en complément par plusieurs pages.
    http.get('/api/v1/quotes', () => HttpResponse.json([])),
    http.get('/api/v1/projects', () => HttpResponse.json([])),
  )
  return renderRoutes(
    [
      { element: <RequireAuth />, children },
      { path: '/connexion', element: <h1>Connexion</h1> },
      { path: '/acces-refuse', element: <h1>Accès refusé</h1> },
    ],
    path,
  )
}

export const person = (id: string, first: string, last: string): Person => ({
  id,
  first_name: first,
  last_name: last,
  email: `${first.toLowerCase()}@iolty.mg`,
  phone: null,
})
export const CLIENT = person(CLIENT_ID, 'Voahangy', 'Randria')
export const ENGINEER = person(ENGINEER_ID, 'Hery', 'Rabe')

export const estimate = (overrides: Partial<Estimate> = {}): Estimate => ({
  method: 'regles',
  model_version: null,
  cost: 108_000_000,
  cost_per_m2: 900_000,
  duration_months: 5,
  resources: {
    workers: 6,
    worker_days: 1512,
    materials: [
      { code: 'ciment', unit: 'sacs', quantity: 384 },
      { code: 'briques', unit: 'unités', quantity: 13200 },
    ],
  },
  warnings: [],
  disclaimer: 'Estimation indicative, non contractuelle.',
  ...overrides,
})

export const simulation = (overrides: Partial<Simulation> = {}): Simulation => ({
  id: 'sim-1',
  label: 'Maison familiale',
  created_at: '2026-12-01T08:00:00Z',
  surface: 120,
  levels: 1,
  rooms: 6,
  construction_type: 'maconnerie_briques',
  roof_type: 'tole',
  finish_level: 'standard',
  region: 'Analamanga',
  estimated_at: '2026-12-01T08:00:00Z',
  demands: [],
  estimate: estimate(),
  ...overrides,
})

export const demand = (overrides: Partial<DemandDetail> = {}): DemandDetail => ({
  visit_completed_at: null,
  study_available: false,
  id: 'dem-1',
  reference: 'DEM-00001',
  title: 'Maison à Ivato',
  city: 'Antananarivo',
  status: 'soumise',
  budget: 150_000_000,
  created_at: '2026-12-01T08:00:00Z',
  updated_at: '2026-12-01T08:00:00Z',
  client: CLIENT,
  engineer: null,
  surface: 110,
  levels: 1,
  rooms: 6,
  construction_type: 'maconnerie_briques',
  roof_type: 'tole',
  finish_level: 'standard',
  region: 'Analamanga',
  description: 'Maison de plain-pied avec trois chambres.',
  address: 'Lot II A 45',
  land_area: 400,
  desired_start: null,
  simulation_id: null,
  assigned_at: null,
  cancel_reason: null,
  events: [
    {
      id: 'ev-1',
      from_status: null,
      to_status: 'soumise',
      note: null,
      created_at: '2026-12-01T08:00:00Z',
      actor_name: 'Voahangy Randria',
    },
  ],
  study: null,
  visit_planned_at: null,
  quotes: [],
  project_id: null,
  can_edit: true,
  can_cancel: true,
  ...overrides,
})

export const quote = (overrides: Partial<Quote> = {}): Quote => ({
  tax_rate: 0,
  discount_kind: 'percent',
  discount_value: 0,
  deposit_kind: 'percent',
  deposit_value: 0,
  id: 'q-1',
  reference: 'DEV-00001-V1',
  request_id: 'dem-1',
  request_reference: 'DEM-00001',
  request_title: 'Maison à Ivato',
  version: 1,
  status: 'brouillon',
  valid_until: '2099-01-01',
  total: 16_282_500,
  notes: null,
  client_comment: null,
  sent_at: null,
  responded_at: null,
  created_at: '2026-12-02T08:00:00Z',
  lines: [
    {
      id: 'l-1',
      service_id: null,
      position: 1,
      category: null,
      designation: 'Maçonnerie de briques',
      unit: 'm²',
      quantity: 250.5,
      unit_price: 65000,
      amount: 16_282_500,
    },
  ],
  engineer_name: 'Hery Rabe',
  client_name: 'Voahangy Randria',
  is_expired: false,
  can_edit: false,
  can_respond: false,
  project_id: null,
  ...overrides,
})

export const task = (overrides: Partial<Task> = {}): Task => ({
  id: 't-1',
  stage_id: 's-1',
  parent_id: null,
  name: 'Fondations',
  description: null,
  position: 1,
  start_date: '2027-01-04',
  end_date: '2027-01-20',
  duration_days: null,
  planned_workers: 6,
  progress: 0,
  status: 'a_faire',
  depends_on: [],
  priority: 'normale',
  actual_start_date: null,
  actual_end_date: null,
  has_children: false,
  is_late: false,
  photo_count: 0,
  ...overrides,
})

export const project = (overrides: Partial<ProjectDetail> = {}): ProjectDetail => ({
  id: 'p-1',
  reference: 'PRJ-00001',
  name: 'Maison à Ivato',
  status: 'planifie',
  progress: 0,
  budget: 16_282_500,
  start_date: '2027-01-04',
  planned_end_date: null,
  client: CLIENT,
  engineer: ENGINEER,
  created_at: '2026-12-03T08:00:00Z',
  request_id: 'dem-1',
  quote_id: 'q-1',
  city: 'Antananarivo',
  surface: 110,
  levels: 1,
  construction_type: 'maconnerie_briques',
  roof_type: 'tole',
  finish_level: 'standard',
  land_area: 300,
  current_stage: 'Gros œuvre',
  late_tasks: 0,
  cover_photo_id: null,
  last_activity_at: '2026-12-03T08:00:00Z',
  actual_start_date: null,
  actual_end_date: null,
  reception_validated_at: null,
  reception_note: null,
  closed_at: null,
  stages: [{ id: 's-1', name: 'Gros œuvre', position: 1, progress: 0 }],
  tasks: [task()],
  materials: [],
  materials_planned_cost: 0,
  materials_used_cost: 0,
  predictions: [],
  warnings: [],
  can_manage: false,
  can_receive: false,
  can_close: false,
  can_reopen: false,
  ...overrides,
})
