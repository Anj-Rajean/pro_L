/**
 * Montant d'une ligne (RG08), arrondi au centime comme le serveur : calcul en millièmes et en
 * centimes entiers, car 0,15 × 1000,5 en virgule flottante donnerait 150,07 au lieu de 150,08.
 */
export function lineAmount(quantity: number, unitPrice: number): number {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return 0
  const product = BigInt(Math.round(quantity * 1000)) * BigInt(Math.round(unitPrice * 100))
  return Number((product + 500n) / 1000n) / 100
}

/** Total du devis, additionné en centimes pour ne pas cumuler les erreurs d'arrondi. */
export function quoteTotal(lines: { quantity: number; unit_price: number }[]): number {
  return lines.reduce((sum, l) => sum + Math.round(lineAmount(l.quantity, l.unit_price) * 100), 0) / 100
}
