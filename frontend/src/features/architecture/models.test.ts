import { describe, it, expect } from 'vitest'
import { plans, layout, preset } from './models'
import { mesh } from './geometry'
import { characteristicsSchema } from '../business/schemas'
describe('Architecture', () => {
  it('propose quinze plans distincts', () =>
    expect(new Set(plans.map((p) => JSON.stringify(p.wings))).size).toBe(15))
  it.each(plans)('$name conserve sa surface et produit des triangles valides', (plan) => {
    const form = preset(plan, 'Analamanga')
    expect(characteristicsSchema.safeParse(form).success).toBe(true)
    for (const levels of [1, plan.levels, 5]) {
      const a = layout(plan, plan.surface, levels, plan.ratio)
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
