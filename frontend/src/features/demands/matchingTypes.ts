export type MatchingMode = 'direct' | 'open' | 'assisted'
export const MODES: {
  value: MatchingMode
  title: string
  description: string
  next: string
  icon: string
}[] = [
  {
    value: 'direct',
    title: 'Je connais déjà un ingénieur',
    description: 'Choisissez un professionnel vérifié et disponible.',
    next: 'Invitation puis confirmation de l’ingénieur.',
    icon: '◎',
  },
  {
    value: 'open',
    title: 'Je souhaite recevoir des candidatures',
    description: 'Publiez votre besoin et comparez les professionnels intéressés.',
    next: 'Candidatures, sélection puis confirmation.',
    icon: '☷',
  },
  {
    value: 'assisted',
    title: 'Aidez-moi à trouver un ingénieur',
    description: 'Comparez des recommandations fondées sur les profils disponibles.',
    next: 'Recommandations, choix puis invitation.',
    icon: '◇',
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
export interface Invitation {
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
