import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { HouseIllustration } from './HouseIllustration'
import { layout, specOf, surfaceCategory } from './illustrationUtils'
import type { HouseSpec } from './types'

const base: HouseSpec = {
  surface: 120,
  floorCount: 2,
  finishingLevel: 'standard',
  roofType: 'tuiles',
  wallMaterial: 'mixte',
}
const draw = (spec: Partial<HouseSpec> = {}) => render(<HouseIllustration {...base} {...spec} />).container

describe('HouseIllustration', () => {
  it.each([
    [0, 340],
    [50, 170],
    [100, 0],
  ])('révèle les couleurs à %i %% du chantier', (progress, y) => {
    const { container } = render(<HouseIllustration {...base} progress={progress} />)
    expect(container.querySelector('clipPath rect')).toHaveAttribute('y', String(y))
    expect(container.querySelector('use[data-progress]')).toHaveAttribute('data-progress', String(progress))
    expect(container.querySelectorAll('[data-part="niveau"]')).toHaveLength(base.floorCount)
  })

  it.each([1, 2, 3, 4, 5])('dessine %i niveau(x), toiture posée au-dessus du dernier', (floorCount) => {
    const svg = draw({ floorCount }).querySelector('svg')
    expect(svg).toHaveAttribute('data-floors', String(floorCount))
    expect(svg?.querySelectorAll('[data-part="niveau"]')).toHaveLength(floorCount)
    expect(svg?.lastElementChild).toHaveAttribute('data-part', 'toiture')
    expect(svg?.querySelectorAll('[data-part="porte"]')).toHaveLength(1)
  })

  it('forme de toiture : déduite du matériau, ou imposée', () => {
    expect(draw({ roofType: 'tole' }).querySelector('svg')).toHaveAttribute('data-roof', 'gable')
    expect(draw({ roofType: 'tuiles' }).querySelector('svg')).toHaveAttribute('data-roof', 'hip')
    expect(draw({ roofType: 'dalle' }).querySelector('svg')).toHaveAttribute('data-roof', 'terrace')
    expect(draw({ roofType: 'tole', roofShape: 'shed' }).querySelector('svg')).toHaveAttribute(
      'data-roof',
      'shed',
    )
    expect(draw({ roofType: 'dalle', roofShape: 'flat' }).querySelector('svg')).toHaveAttribute(
      'data-roof',
      'flat',
    )
  })

  it('même configuration, même dessin ; finition et matériau changent le dessin', () => {
    const html = (spec: Partial<HouseSpec> = {}) => draw(spec).innerHTML.replace(/toit[a-zA-Z0-9]+/g, 'toit')
    expect(html()).toBe(html())
    expect(html({ finishingLevel: 'economique' })).not.toBe(html())
    expect(html({ finishingLevel: 'haut_standing' })).not.toBe(html())
    expect(html({ wallMaterial: 'bois' })).not.toBe(html())
    expect(html({ roofType: 'tole' })).not.toBe(html())
  })

  it('revêtements : briques en économique, parement en haut standing, jamais d’éléments inventés', () => {
    expect(
      draw({ finishingLevel: 'economique', wallMaterial: 'maconnerie_briques' }).querySelector(
        '[data-texture="brick"]',
      ),
    ).not.toBeNull()
    expect(
      draw({ finishingLevel: 'haut_standing', wallMaterial: 'beton_arme', surface: 300 }).querySelector(
        '[data-texture="wood"]',
      ),
    ).not.toBeNull()
    const html = draw({ finishingLevel: 'haut_standing' }).innerHTML
    expect(html).not.toMatch(/piscine|garage|balcon/)
  })

  it('décorative, mention indicative sur demande', () => {
    const container = draw()
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(container).not.toHaveTextContent('Illustration indicative')
    expect(render(<HouseIllustration {...base} note />).container).toHaveTextContent(
      'Illustration indicative',
    )
  })
})

describe('géométrie', () => {
  it('surface : emprise plus grande, terrain connu plus grand', () => {
    const width = (spec: Partial<HouseSpec>) => {
      const { x } = layout({ ...base, ...spec }).house
      return x[1] - x[0]
    }
    expect(width({ surface: 45, floorCount: 1 })).toBeLessThan(width({ surface: 80, floorCount: 1 }))
    expect(width({ surface: 200, floorCount: 5 })).toBeLessThan(width({ surface: 500, floorCount: 5 }))
    const site = (landArea: number | null) => layout({ ...base, landArea }).site.x[1]
    expect(site(900)).toBeGreaterThan(site(null))
  })

  it('catégories de surface', () => {
    expect([45, 80, 120, 200, 350, 500].map(surfaceCategory)).toEqual([
      'compacte',
      'petite',
      'familiale',
      'grande',
      'spacieuse',
      'residence',
    ])
  })

  it('données de l’API : valeurs inconnues ramenées à une valeur neutre', () => {
    expect(
      specOf({
        surface: 90,
        levels: 2,
        roof_type: 'chaume',
        construction_type: 'paille',
        finish_level: null,
      }),
    ).toMatchObject({ roofType: 'tole', wallMaterial: 'mixte', finishingLevel: 'standard', landArea: null })
  })
})
