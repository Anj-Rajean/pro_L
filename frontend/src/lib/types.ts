/** Types des réponses de l'API IOLTY (miroir des schémas Pydantic). */

export type RoleKind = 'CLIENT' | 'ENGINEER' | 'ADMIN'
export type UserStatus = 'pending_verification' | 'active' | 'suspended' | 'deactivated'
export type Availability = 'available' | 'busy' | 'unavailable'

export interface SessionUser {
  id: string
  email: string
  first_name: string
  last_name: string
  role_code: string
  role_name: string
  role_kind: RoleKind
  permissions: string[]
  avatar_url: string | null
  mfa_enabled: boolean
}

export interface AuthenticatedResponse {
  status: 'authenticated'
  access_token: string
  token_type: 'bearer'
  expires_at: string
  user: SessionUser
  recovery_codes_remaining: number | null
}

export interface MfaRequiredResponse {
  status: 'mfa_required'
  challenge_token: string
  expires_at: string
  methods: ('totp' | 'recovery_code')[]
}

export interface MfaEnrollmentRequiredResponse {
  status: 'mfa_enrollment_required'
  challenge_token: string
  expires_at: string
}

export type LoginResponse = AuthenticatedResponse | MfaRequiredResponse | MfaEnrollmentRequiredResponse

export interface EnrollmentConfirmResponse extends AuthenticatedResponse {
  recovery_codes: string[]
}

export interface Message {
  message: string
}

export interface RoleSummary {
  id: string
  code: string
  name: string
  kind: RoleKind
}

export interface ClientProfile {
  address: string | null
  city: string | null
  region: string | null
  postal_code: string | null
}

export interface EngineerProfile {
  verification_status?: string
  verification_reason?: string | null
  submitted_at?: string | null
  intervention_region?: string | null
  capacity?: number
  specialization: string | null
  qualification: string | null
  years_experience: number
  registration_number: string | null
  professional_address: string | null
  bio: string | null
  availability: Availability
  availability_note: string | null
}

export interface Profile {
  permissions?: string[]
  id: string
  email: string
  email_verified: boolean
  first_name: string
  last_name: string
  phone: string | null
  avatar_url: string | null
  status: UserStatus
  role: RoleSummary
  created_at: string
  last_login_at: string | null
  mfa_enabled: boolean
  /** Faux pour un compte créé avec Google qui n'a pas encore défini de mot de passe. */
  has_password: boolean
  google_linked: boolean
  client_profile: ClientProfile | null
  engineer_profile: EngineerProfile | null
}

export interface NotificationPreferences {
  demand_updates: boolean
  quote_updates: boolean
  project_updates: boolean
  product_news: boolean
  security_alerts: true
}

export interface SessionInfo {
  id: string
  device: string | null
  browser: string | null
  ip_address: string | null
  created_at: string
  last_activity_at: string
  expires_at: string
  current: boolean
}

export interface LoginHistoryEntry {
  id: string
  created_at: string
  success: boolean
  reason: string
  ip_address: string | null
  user_agent: string | null
}

export interface MfaStatus {
  enabled: boolean
  enabled_at: string | null
  required_by_role: boolean
  recovery_codes_remaining: number
}

export interface MfaSetup {
  secret: string
  otpauth_uri: string
}

export interface Page<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

export interface UserListItem {
  id: string
  email: string
  first_name: string
  last_name: string
  status: UserStatus
  role: RoleSummary
  avatar_url: string | null
  mfa_enabled: boolean
  created_at: string
  last_login_at: string | null
  /** Données personnelles effacées (compte supprimé) : plus aucune action possible. */
  anonymized_at: string | null
}

export interface AdminSession {
  id: string
  device: string | null
  browser: string | null
  ip_address: string | null
  created_at: string
  last_activity_at: string
  expires_at: string
}

export interface UserDetail extends UserListItem {
  phone: string | null
  email_verified: boolean
  mfa_enabled_at: string | null
  recovery_codes_remaining: number
  client_profile: ClientProfile | null
  engineer_profile: EngineerProfile | null
  sessions: AdminSession[]
}

export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired'

export interface Invitation {
  id: string
  email: string
  first_name: string
  last_name: string
  role: RoleSummary
  status: InvitationStatus
  created_at: string
  expires_at: string
  accepted_at: string | null
  invited_by: string | null
}

export interface InvitationPreview {
  email: string
  first_name: string
  last_name: string
  role_name: string
  expires_at: string
}

export interface Permission {
  id: string
  code: string
  category: string
  description: string
}

export interface Role {
  id: string
  code: string
  name: string
  description: string
  kind: RoleKind
  is_system: boolean
  mfa_required: boolean
  user_count: number
  permissions: string[]
}

export interface AuditLog {
  id: string
  created_at: string
  action: string
  actor_id: string | null
  actor_email: string | null
  target_type: string | null
  target_id: string | null
  ip_address: string | null
  details: Record<string, unknown>
}

export interface CountBy {
  key: string
  label: string
  count: number
}

export interface DailyCount {
  day: string
  count: number
}

export interface Statistics {
  total_users: number
  by_role: CountBy[]
  by_status: CountBy[]
  mfa_enabled: number
  mfa_rate: number
  active_sessions: number
  registrations_last_30_days: DailyCount[]
  logins_last_7_days: DailyCount[]
  failed_logins_last_7_days: number
  pending_invitations: number
}

export interface SecurityPolicy {
  password_min_length: number
  lockout_threshold: number
  lockout_minutes: number
  require_email_verification: boolean
  notify_new_device: boolean
  updated_at: string
}
