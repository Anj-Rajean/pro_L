import type { FieldValues, Path, UseFormSetError } from 'react-hook-form'

import { ApiError } from './api'

/**
 * Reporte les erreurs de validation renvoyées par l'API sur les champs du formulaire.
 * Renvoie le message général à afficher si l'erreur ne concerne aucun champ connu.
 */
export function applyApiErrors<T extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<T>,
  knownFields: readonly string[],
  rename: (field: string) => string = (field) => field,
): string | null {
  if (!(error instanceof ApiError)) return 'Une erreur inattendue est survenue.'
  let general: string | null = null
  if (error.fields.length === 0) return error.message
  for (const item of error.fields) {
    const field = rename(item.field)
    const { message } = item
    if (knownFields.includes(field)) setError(field as Path<T>, { type: 'server', message })
    else general = message
  }
  return general
}

export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Une erreur inattendue est survenue.'
}

/** Lit un jeton transmis dans le fragment d'URL (#token=…), jamais envoyé au serveur web. */
export function readTokenFromHash(): string | null {
  const match = /(?:^#|&)token=([A-Za-z0-9_-]{20,200})/.exec(window.location.hash)
  return match?.[1] ?? null
}

/** Retire le jeton de la barre d'adresse (historique, captures d'écran, partage). */
export function clearHash(): void {
  if (window.location.hash) {
    window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
  }
}
