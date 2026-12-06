/** RG08 : même calcul et même arrondi que le serveur (au centime). */
export function lineAmount(quantity: number, unitPrice: number): number {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return 0
  return Math.round(quantity * unitPrice * 100) / 100
}
