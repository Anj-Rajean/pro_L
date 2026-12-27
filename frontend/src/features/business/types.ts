/** Types des réponses de l'API des modules métier (miroir des schémas Pydantic). */

export interface Characteristics {
  house_model?: string | null
  surface: number
  levels: number
  rooms: number
  construction_type: string
  roof_type: string
  finish_level: string
  region: string | null
}

export interface MaterialEstimate {
  label?: string | null
  code: string
  unit: string
  quantity: number
}

export interface Estimate {
  model_name?: string | null
  method: 'regles' | 'modele'
  model_version: number | null
  cost: number
  cost_per_m2: number
  duration_months: number
  resources: { workers: number; worker_days: number; materials: MaterialEstimate[] }
  warnings: string[]
  disclaimer: string
}

export interface Simulation extends Characteristics {
  ai_parameters?: Record<string, unknown> | null
  id: string
  label: string | null
  created_at: string
  estimated_at: string
  demands: { id: string; reference: string }[]
  estimate: Estimate
}

export interface Person {
  id: string
  first_name: string
  last_name: string
  email: string
  phone: string | null
}

export interface EngineerChoice extends Person {
  specialization: string | null
  availability: string | null
  open_requests: number
}

export interface RequestEvent {
  id: string
  from_status: string | null
  to_status: string
  note: string | null
  created_at: string
  actor_name: string | null
}

export interface Study {
  id: string
  visit_date: string | null
  soil_type: string | null
  site_access: string | null
  observations: string | null
  constraints: string | null
  recommendations: string | null
  feasible: boolean | null
  status: 'brouillon' | 'validee'
  validated_at: string | null
  updated_at: string
}

export interface QuoteBrief {
  id: string
  version: number
  status: string
  total: number
  sent_at: string | null
  is_expired: boolean
}

export interface DemandSummary extends Characteristics {
  matching_mode?: string
  publication_status?: string
  id: string
  reference: string
  title: string
  city: string
  status: string
  budget: number | null
  created_at: string
  updated_at: string
  visit_planned_at: string | null
  client: Person
  engineer: Person | null
}

export interface DemandDetail extends DemandSummary {
  visit_completed_at: string | null
  study_available: boolean
  description: string
  address: string
  land_area: number | null
  desired_start: string | null
  simulation_id: string | null
  assigned_at: string | null
  cancel_reason: string | null
  events: RequestEvent[]
  study: Study | null
  quotes: QuoteBrief[]
  project_id: string | null
  can_edit: boolean
  can_cancel: boolean
}

export interface Service {
  id: string
  designation: string
  category: string
  unit: string
  unit_price: number
  active: boolean
}

export interface QuoteLine {
  description?: string
  discount_kind?: 'amount' | 'percent'
  discount_value?: number
  prediction_id?: string | null
  prediction_code?: string | null
  id: string
  service_id: string | null
  position: number
  category: string | null
  designation: string
  unit: string
  quantity: number
  unit_price: number
  amount: number
}

export interface QuoteDetails {
  client_name: string
  client_email: string
  client_phone: string
  client_address: string
  engineer_name: string
  engineer_email: string
  engineer_phone: string
  site_address: string
  site_city: string
  site_region: string
  description: string
  characteristics?: Characteristics | null
}
export interface QuoteFinancials {
  subtotal_ht: number
  discount_amount: number
  total_ht: number
  tax_amount: number
  total_ttc: number
  deposit_amount: number
  balance_after_deposit: number
}

export interface Amendment {
  id: string
  description: string
  amount_ht: number
  proposed_end: string | null
  status: 'envoye' | 'accepte' | 'refuse'
  created_at: string
  responded_at: string | null
}

export interface Quote {
  review_state?: 'brouillon' | 'verification' | 'pret'
  amendments?: Amendment[]
  revised_total_ht?: number | null
  revised_total_ttc?: number
  can_amend?: boolean
  can_answer_amendment?: boolean
  can_revise?: boolean
  can_withdraw?: boolean
  lots?: string[]
  terms?: Partial<Record<'payment' | 'schedule' | 'conditions' | 'special' | 'exclusions', string>>
  details?: QuoteDetails | null
  financials?: QuoteFinancials | null
  tax_rate?: number | null
  discount_kind?: 'percent' | 'amount'
  discount_value?: number
  deposit_kind?: 'percent' | 'amount'
  deposit_value?: number
  proposed_start?: string | null
  proposed_end?: string | null
  id: string
  reference: string
  request_id: string
  request_reference: string
  request_title: string
  version: number
  status: string
  valid_until: string | null
  total: number
  notes: string | null
  client_comment: string | null
  sent_at: string | null
  responded_at: string | null
  created_at: string
  lines: QuoteLine[]
  engineer_name: string
  client_name: string
  is_expired: boolean
  can_edit: boolean
  can_respond: boolean
  project_id: string | null
}

export type WorkKind = 'work' | 'prior_study' | 'reception'
export interface Stage {
  baseline_end?: string | null
  variance_days?: number | null
  start_date?: string | null
  end_date?: string | null
  duration_days?: number | null
  work_kind?: WorkKind
  description?: string | null
  id: string
  name: string
  position: number
  progress: number
}

export interface Task {
  active_delay?: { id: string; reason: string; available_on?: string | null } | null
  work_kind?: WorkKind
  quote_line_id?: string | null
  archive_reason?: string | null
  target_quantity?: number | null
  measured_quantity?: number | null
  unit?: string | null
  responsible_name?: string | null
  initial_quantity?: number | null
  initial_unit?: string | null
  baseline_days?: number | null
  baseline_start?: string | null
  baseline_end?: string | null
  validated_at?: string | null
  id: string
  stage_id: string
  parent_id: string | null
  name: string
  description: string | null
  position: number
  start_date: string | null
  end_date: string | null
  duration_days: number | null
  planned_workers: number | null
  progress: number
  status: string
  depends_on: string[]
  priority: string
  actual_start_date: string | null
  actual_end_date: string | null
  has_children: boolean
  is_late: boolean
  photo_count: number
}

export interface Material {
  id: string
  task_id: string | null
  name: string
  unit: string
  planned_quantity: number
  used_quantity: number
  unit_price: number
  planned_cost: number
  used_cost: number
  note: string | null
}

export interface PlanningProposal {
  model_name?: string
  warnings?: string[]
  total_days: number
  workers: number
  stages: { name: string; parallel: boolean; tasks: { name: string; days: number; workers: number }[] }[]
  materials: { code: string; name: string; unit: string; quantity: string; unit_price: string }[]
}

export interface Prediction {
  id: string
  method: string
  model_version: number | null
  cost: number
  duration_months: number
  resources: PlanningProposal
  status: 'proposee' | 'validee' | 'rejetee'
  review_note: string | null
  reviewed_at: string | null
  created_at: string
}

export interface ProjectSummary {
  house_model?: string | null
  progress_available?: boolean
  can_edit_dates?: boolean
  can_cancel?: boolean
  id: string
  reference: string
  name: string
  status: string
  progress: number
  budget: number
  start_date: string | null
  planned_end_date: string | null
  workforce_capacity?: number | null
  baseline_end_date?: string | null
  contract_end_date?: string | null
  /** Jours calendaires entre la fin réelle ou prévisionnelle et l’échéance contractuelle. */
  contract_gap_days?: number | null
  client: Person
  engineer: Person
  created_at: string
  request_id: string
  quote_id: string
  city: string
  surface: number
  levels: number
  construction_type: string
  roof_type: string
  finish_level: string
  land_area: number | null
  current_stage: string | null
  late_tasks: number
  cover_photo_id: string | null
  last_activity_at: string
}

export interface ProjectEvent {
  task_id?: string | null
  photo_ids?: string[]
  incident?: boolean
  id: string
  kind: 'projet' | 'planning' | 'avancement' | 'photo' | 'reception'
  title: string
  detail: string | null
  author_name: string | null
  created_at: string
}

export interface Labor {
  id: string
  task_id: string
  worker: string
  qualification: string
  rate: number
  unit: 'jour' | 'heure'
  planned: number
  actual: number | null
  receipt: string | null
  planned_cost: number
  actual_cost: number | null
}
export interface ProjectDetail extends ProjectSummary {
  handover?: import('../projects/handoverTypes').Handover
  labor?: Labor[]
  work_blockers?: string[]
  cancelled_at?: string | null
  cancellation_reason?: string | null
  actual_start_date: string | null
  actual_end_date: string | null
  reception_validated_at: string | null
  reception_note: string | null
  closed_at: string | null
  stages: Stage[]
  tasks: Task[]
  materials: Material[]
  materials_planned_cost: number
  materials_used_cost: number
  predictions: Prediction[]
  warnings: string[]
  /** Jours fériés des années couvertes par le planning. */
  holidays?: string[]
  can_manage: boolean
  can_receive: boolean
  can_close: boolean
  can_reopen: boolean
}

export interface CriticalTask {
  id: string
  name: string
  duration_days: number
  early_start: number
  early_finish: number
  late_start: number
  late_finish: number
  total_float: number
  free_float: number
  critical: boolean
  start_date: string | null
  end_date: string | null
}

export interface CriticalPath {
  missing: string[]
  total_days: number | null
  start_date: string | null
  end_date: string | null
  tasks: CriticalTask[]
}

export interface ProgressEntry {
  /** Jour du constat sur le chantier, distinct de la date de saisie. */
  observed_on?: string | null
  available_on?: string | null
  delay?: boolean | null
  measured_quantity?: number | null
  verified?: boolean
  validated?: boolean
  id: string
  previous_progress: number
  progress: number
  previous_status: string | null
  status: string | null
  observation: string | null
  author_name: string | null
  created_at: string
}

export interface Photo {
  id: string
  task_id: string
  caption: string | null
  created_at: string
}

export interface CostReference {
  code: string
  category: string
  label: string
  unit: string
  value: number
  updated_at: string | null
}

export interface ReferenceProject extends Characteristics {
  id: string
  cost: number
  duration_months: number
  year: number
  source: string
  note: string | null
  created_at: string
}

export interface RegressionMetrics {
  mae: number
  mape: number
  r2: number
}

export interface PredictionModel {
  id: string
  version: number
  algorithm: string
  sample_count: number
  metrics: {
    folds: number
    alpha: number
    cost: RegressionMetrics
    duration: RegressionMetrics
    baseline_rules: { cost: RegressionMetrics; duration: RegressionMetrics }
    better_than_rules: boolean
  }
  active: boolean
  created_at: string
}
