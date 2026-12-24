import type { Characteristics } from '../business/types'

export type MatchingMode = 'direct' | 'open' | 'assisted'
export const MODES: {
  value: MatchingMode
  title: string
  description: string
}[] = [
  {
    value: 'direct',
    title: 'Je connais déjà un ingénieur',
    description: 'Recherchez son profil et envoyez-lui une invitation.',
  },
  {
    value: 'open',
    title: 'Je souhaite recevoir des candidatures',
    description: 'Publiez votre demande et comparez les profils reçus.',
  },
  {
    value: 'assisted',
    title: 'Aidez-moi à trouver un ingénieur',
    description: 'Découvrez les profils recommandés pour votre projet.',
  },
]
export interface PublicEngineer {
  id: string
  name: string
  specialization: string | null
  qualification: string | null
  years_experience: number
  region: string | null
  availability: string
  bio: string | null
  verified: boolean
  open_requests: number
  capacity: number
  score: number | null
  criteria: Record<string, number>
  missing: string[]
}
export interface ProjectFeatures extends Characteristics {
  land_area: number | null
  desired_start: string | null
}

export interface Invitation {
  features: ProjectFeatures | null
  id: string
  request_id: string
  engineer_id: string
  title: string
  city: string
  status: string
  expires_at: string | null
}
export interface Application {
  id: string
  engineer: PublicEngineer
  message: string
  status: string
}
export const INVITATION_LABELS: Record<string, string> = {
  pending: 'En attente de confirmation',
  accepted: 'Prise en charge confirmée',
  declined: 'Refusée',
  expired: 'Expirée',
  cancelled: 'Annulée',
  legacy: 'Affectation antérieure à la confirmation obligatoire',
}
