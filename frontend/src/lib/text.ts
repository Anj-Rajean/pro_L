/** Texte comparable : sans accents ni majuscules. */
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Vrai si le texte contient tous les mots cherchés. */
export function includesAll(query: string, ...parts: (string | null | undefined)[]): boolean {
  const text = fold(parts.filter(Boolean).join(' '))
  return fold(query)
    .split(/\s+/)
    .every((word) => text.includes(word))
}
