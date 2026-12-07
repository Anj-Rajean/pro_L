import type { BadgeTone } from '@/components/ui/Badge'

import type { VersionStatus } from './types'

/** Coordonnées publiées dans les conditions générales (article 24). */
export const CONTACT = {
  email: 'anjc3257@gmail.com',
  phone: '+261 34 26 564 46',
  country: 'Madagascar',
} as const

export const VERSION_STATUS: Record<VersionStatus, { label: string; tone: BadgeTone }> = {
  DRAFT: { label: 'Brouillon', tone: 'warning' },
  SCHEDULED: { label: 'Programmée', tone: 'accent' },
  PUBLISHED: { label: 'En vigueur', tone: 'success' },
  ARCHIVED: { label: 'Archivée', tone: 'neutral' },
}

export const SOURCE_LABELS: Record<string, string> = {
  REGISTRATION: 'À l’inscription',
  LOGIN: 'À la connexion',
  SETTINGS: 'Dans les paramètres',
  TERMS_UPDATE: 'Après une mise à jour',
}

export const DOCUMENT_TYPES: Record<string, string> = {
  TERMS_OF_SERVICE: 'Conditions d’utilisation',
  PRIVACY_POLICY: 'Politique de confidentialité',
  LEGAL_NOTICE: 'Mentions légales',
  THIRD_PARTY_LICENSES: 'Licences tierces',
}

/** Numéro proposé pour la version suivante : 1.0 → 1.1. */
export function nextVersion(versions: { version: string }[]): string {
  const highest = versions
    .map((v) => v.version.split('.').map(Number))
    .sort((a, b) => (b[0] ?? 0) - (a[0] ?? 0) || (b[1] ?? 0) - (a[1] ?? 0))[0]
  return highest ? `${highest[0] ?? 1}.${(highest[1] ?? 0) + 1}` : '1.0'
}
