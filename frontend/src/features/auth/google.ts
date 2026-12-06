/** Connexion Google : disponibilité côté serveur et messages des codes de retour `?google=`. */
import { useQuery } from '@tanstack/react-query'

import { api } from '@/lib/api'

interface Providers {
  google: boolean
}

export function useProviders() {
  return useQuery({
    queryKey: ['auth', 'providers'],
    queryFn: ({ signal }) => api<Providers>('/auth/providers', { auth: false, signal }),
    staleTime: 5 * 60_000,
    retry: false,
  })
}

/** Messages correspondant aux codes `?google=` renvoyés par le serveur. */
export const GOOGLE_MESSAGES: Record<string, string> = {
  cancelled: 'Connexion avec Google annulée.',
  failed: 'La connexion avec Google a échoué. Réessayez.',
  suspended: 'Ce compte est suspendu. Contactez l’administrateur.',
  unavailable: 'Ce compte n’est plus actif.',
  email_not_verified: 'Google n’a pas confirmé cette adresse email : connexion impossible.',
  other_account: 'Ce compte IOLTY est déjà associé à un autre compte Google.',
  cgu: 'Aucun compte IOLTY n’existe encore pour cette adresse Google. Acceptez les conditions d’utilisation ci-dessous, puis choisissez de nouveau « Continuer avec Google ».',
}

export function googleMessage(code: string | null): string | null {
  return code ? (GOOGLE_MESSAGES[code] ?? GOOGLE_MESSAGES.failed ?? null) : null
}
