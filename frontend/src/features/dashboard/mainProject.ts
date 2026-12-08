const KEY = 'iolty.projet-principal'

/** Choix d'affichage du client : un simple identifiant de projet, jamais une donnée d'authentification. */
export function readMainProject(): string | null {
  try {
    return window.localStorage.getItem(KEY)
  } catch {
    return null // Stockage désactivé : le projet le plus récent est affiché.
  }
}

export function saveMainProject(id: string): void {
  try {
    window.localStorage.setItem(KEY, id)
  } catch {
    // Le choix vaut alors pour la visite en cours.
  }
}
