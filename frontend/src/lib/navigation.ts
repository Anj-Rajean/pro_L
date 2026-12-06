/**
 * Chargement complet d'une page : efface tout l'état en mémoire (jeton d'accès, cache des
 * requêtes contenant des données personnelles). Isolé ici pour pouvoir le simuler en test.
 */
export function hardNavigate(path: string): void {
  window.location.replace(path)
}
