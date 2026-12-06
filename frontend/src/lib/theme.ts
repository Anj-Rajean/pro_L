import { useSyncExternalStore } from 'react'

/** Apparence choisie par l'utilisateur. Simple préférence d'affichage : aucune donnée sensible. */
export type ThemePreference = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'iolty.apparence'
const listeners = new Set<() => void>()

function read(): ThemePreference {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : 'system'
  } catch {
    return 'system'
  }
}

/** Applique la préférence à <html> : « system » laisse la main à prefers-color-scheme. */
export function applyTheme(preference: ThemePreference = read()): void {
  const root = document.documentElement
  if (preference === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', preference)
}

export function setThemePreference(preference: ThemePreference): void {
  try {
    if (preference === 'system') window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, preference)
  } catch {
    // Stockage indisponible (navigation privée stricte) : le choix vaut pour la session en cours.
  }
  applyTheme(preference)
  current = preference
  listeners.forEach((listener) => listener())
}

let current: ThemePreference | null = null

export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => (current ??= read()),
    () => 'system',
  )
}
