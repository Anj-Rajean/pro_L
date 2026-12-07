export type VersionStatus = 'DRAFT' | 'SCHEDULED' | 'PUBLISHED' | 'ARCHIVED'

export interface VersionSummary {
  version: string
  language: string
  status: VersionStatus
  change_summary: string | null
  requires_acceptance: boolean
  effective_at: string | null
  published_at: string | null
}

export interface LegalVersion extends VersionSummary {
  id: string
  code: string
  title: string
  content: string
  content_hash: string
  is_current: boolean
}

export interface PendingDocument {
  version_id: string
  code: string
  title: string
  version: string
  effective_at: string
  change_summary: string | null
  first_acceptance: boolean
}

export interface LegalStatus {
  up_to_date: boolean
  pending: PendingDocument[]
}

export interface Acceptance {
  id: string
  code: string
  title: string
  version: string
  accepted_at: string
  acceptance_source: string
  content_hash: string
}

export interface PrivacyPreference {
  purpose: string
  is_granted: boolean
  updated_at: string | null
  can_grant: boolean
  history: { is_granted: boolean; decided_at: string; notice_version: string | null }[]
}

export interface AdminVersion extends VersionSummary {
  id: string
  is_current: boolean
  content_hash: string
  created_at: string
  created_by_name: string | null
  acceptances: number
}

export interface AdminDocument {
  id: string
  code: string
  title: string
  document_type: string
  versions: AdminVersion[]
}

export interface AdminVersionDetail extends AdminVersion {
  document_id: string
  code: string
  title: string
  content: string
}

export interface LegalStatistics {
  code: string
  title: string
  current_version: string | null
  active_users: number
  up_to_date: number
  pending: number
  rate: number
}

export interface VersionAcceptance {
  user_id: string
  user_name: string
  email: string
  accepted_at: string
  acceptance_source: string
}
