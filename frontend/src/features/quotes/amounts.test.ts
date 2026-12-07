import { describe, expect, it } from 'vitest'

import { lineAmount, quoteTotal } from './amounts'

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
