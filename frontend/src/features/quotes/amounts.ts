/**
 * Montant d'une ligne (RG08), arrondi au centime comme le serveur : calcul en millièmes et en
 * centimes entiers, car 0,15 × 1000,5 en virgule flottante donnerait 150,07 au lieu de 150,08.
 */
export function lineAmount(
  quantity: number,
  unitPrice: number,
  kind: 'percent' | 'amount' = 'percent',
  discount = 0,
): number {
  if (!Number.isFinite(quantity) || !Number.isFinite(unitPrice)) return 0
  const product = BigInt(Math.round(quantity * 1000)) * BigInt(Math.round(unitPrice * 100))
  // Aucun arrondi du brut avant application de la remise.
  const net =
    kind === 'percent' ? product * (10000n - cents(discount)) : (product - cents(discount) * 1000n) * 10000n
  return Number((net + 5000000n) / 10000000n) / 100
}

type PricedLine = {
  quantity: number
  unit_price: number
  discount_kind?: 'percent' | 'amount'
  discount_value?: number
}
export const netAmount = (line: PricedLine) =>
  lineAmount(line.quantity, line.unit_price, line.discount_kind, line.discount_value)

/** Total du devis, additionné en centimes pour ne pas cumuler les erreurs d'arrondi. */
export function quoteTotal(lines: PricedLine[]): number {
  return lines.reduce((sum, l) => sum + Math.round(netAmount(l) * 100), 0) / 100
}

export interface QuoteAdjustments {
  tax_rate: number
  discount_kind: 'percent' | 'amount'
  discount_value: number
  deposit_kind: 'percent' | 'amount'
  deposit_value: number
}

const cents = (value: number) => BigInt(Math.round((Number.isFinite(value) ? value : 0) * 100))
const percentOf = (base: bigint, rate: number) => (base * cents(rate) + 5000n) / 10000n

/** Même ordre et même arrondi que Decimal côté API ; les montants intermédiaires sont en centimes. */
export function quoteFinancials(lines: PricedLine[], a: QuoteAdjustments) {
  const subtotal = cents(quoteTotal(lines))
  const discount =
    a.discount_kind === 'percent' ? percentOf(subtotal, a.discount_value) : cents(a.discount_value)
  const ht = subtotal - discount
  const tax = percentOf(ht, a.tax_rate)
  const ttc = ht + tax
  const deposit = a.deposit_kind === 'percent' ? percentOf(ttc, a.deposit_value) : cents(a.deposit_value)
  const value = (n: bigint) => Number(n) / 100
  return {
    subtotal_ht: value(subtotal),
    discount_amount: value(discount),
    total_ht: value(ht),
    tax_amount: value(tax),
    total_ttc: value(ttc),
    deposit_amount: value(deposit),
    balance_after_deposit: value(ttc - deposit),
  }
}

const quoteCurrency = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })
/** Valeur contractuelle au centime, comme sur le PDF. */
export const formatQuoteAr = (value: number) => `${quoteCurrency.format(value)} Ar`
