import { describe, it, expect } from 'vitest'
import { plans, layout, preset, singleStorey } from './models'
import { mesh } from './geometry'
import { characteristicsSchema } from '../business/schemas'
describe('Architecture', () => {
  it('propose cinq plans distincts', () =>
    expect(new Set(plans.map((p) => JSON.stringify(p.wings))).size).toBe(5))
  it('limite uniquement la maison compacte au RDC', () => {
    expect(plans.filter(singleStorey).map((p) => p.style)).toEqual(['Maison compacte'])
  })
  it.each(plans)('$name conserve sa surface et produit des triangles valides', (plan) => {
    const form = preset(plan, 'Analamanga')
    expect(characteristicsSchema.safeParse(form).success).toBe(true)
    for (const levels of singleStorey(plan) ? [1] : [1, 2, 3, 4]) {
      const a = layout(plan, plan.surface, levels, plan.ratio)
      expect(a.every((wing) => wing.n === levels)).toBe(true)
      expect(a.reduce((s, v) => s + v.w * v.d * v.n, 0)).toBeCloseTo(plan.surface)
      const { data } = mesh({
        plan,
        form: { ...form, levels },
        height: 3,
        beds: plan.beds,
        baths: 2,
        ratio: plan.ratio,
        land: 0,
        angle: 0,
        garage: true,
        deck: true,
        balcony: true,
      })
      expect(data.length % 30).toBe(0)
      expect(data.every(Number.isFinite)).toBe(true)
    }
  })
})

import { perFloor, totalArea, withLevels } from './area'
describe('Surface habitable', () => {
  it.each([
    ['100', 3, '300'],
    ['20', 2, '40'],
    ['125', 4, '500'],
    ['55.3', 3, '165.9'],
  ])('convertit %s m² sur %i niveaux', (area, levels, expected) => {
    expect(totalArea(area, levels)).toBe(expected)
    const values = { nb_niveaux: String(levels), surface_habitable_m2: expected }
    expect(perFloor(values)).toBe(area)
    expect(withLevels(values, '1').surface_habitable_m2).toBe(area)
  })
  it('ne remplace pas une saisie vide par zéro', () => expect(totalArea('', 3)).toBe(''))
})
