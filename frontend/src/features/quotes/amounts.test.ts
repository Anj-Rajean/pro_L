import { describe, expect, it } from 'vitest'

import { lineAmount, quoteTotal, quoteFinancials } from './amounts'

describe('Montants du devis (identiques au serveur)', () => {
  it.each([
    [250.5, 65000, 16_282_500],
    [130, 48000.55, 6_240_071.5],
    [0.15, 1000.5, 150.08], // 150,075 → demi-centime supérieur
    [0.005, 1, 0.01],
    [Number.NaN, 10, 0],
  ])('%d × %d = %d', (quantity, price, expected) => {
    expect(lineAmount(quantity, price)).toBe(expected)
  })

  it('additionne sans dérive', () => {
    expect(quoteTotal(Array.from({ length: 200 }, () => ({ quantity: 1, unit_price: 0.1 })))).toBe(20)
  })
})

// Cas identique au test Decimal backend : arrondis à chaque étape et acompte sur TTC.
it('calcule remise HT puis TVA et acompte TTC', () => {
  expect(
    quoteFinancials([{ quantity: 0.15, unit_price: 1000.5 }], {
      tax_rate: 17.5,
      discount_kind: 'percent',
      discount_value: 10,
      deposit_kind: 'percent',
      deposit_value: 30,
    }),
  ).toEqual({
    subtotal_ht: 150.08,
    discount_amount: 15.01,
    total_ht: 135.07,
    tax_amount: 23.64,
    total_ttc: 158.71,
    deposit_amount: 47.61,
    balance_after_deposit: 111.1,
  })
  expect(
    quoteFinancials([{ quantity: 1, unit_price: 1000 }], {
      tax_rate: 20,
      discount_kind: 'amount',
      discount_value: 100,
      deposit_kind: 'amount',
      deposit_value: 200,
    }),
  ).toMatchObject({ total_ttc: 1080, balance_after_deposit: 880 })
})

it('applique les remises par ligne avant la remise globale et arrondit une seule fois', () => {
  const painting = { quantity: 180, unit_price: 25000, discount_kind: 'percent', discount_value: 10 } as const
  expect(quoteTotal([painting, { quantity: 1, unit_price: 250000 }])).toBe(4_300_000)
  expect(quoteTotal([{ quantity: 0.005, unit_price: 1, discount_kind: 'percent', discount_value: 50 }])).toBe(
    0,
  )
  expect(quoteTotal([{ quantity: 1, unit_price: 100, discount_kind: 'amount', discount_value: 5.25 }])).toBe(
    94.75,
  )
})
