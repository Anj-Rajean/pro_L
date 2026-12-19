export interface Handover {
  revision: number
  version: number
  manage: boolean
  owner: boolean
  address?: string
  controls?: string
  document?: string
  prepared_at?: string | null
  acknowledged_at?: string | null
  accepted_at?: string | null
  pdf_error?: boolean
  dispute?: string | null
  has_annex?: boolean
  appointment?: {
    at: string
    place: string
    minutes: number
    status: string
    note?: string | null
  }
  delivery?: {
    at: string
    recipient: string
    place: string
    keys?: number
    no_keys_reason?: string
    equipment: string
    note?: string | null
  }
  reserves: {
    place: string
    note: string
    status: string
    responsible: string
    due: string | null
    correction?: string
    verification?: string
  }[]
  history: {
    revision: number
    version: number
    label: string
    actor: string
    at: string
    details: Record<string, unknown>
  }[]
}
