import { plans } from '../architecture/models'
import {
  constructionLabel,
  finishLabel,
  formatAr,
  formatNumber,
  levelsLabel,
  MATERIAL_LABELS,
  roofLabel,
} from '../business/labels'
import type { Simulation } from '../business/types'

export const MAX_COMPARED = 3

export const simulationName = (sim: Simulation): string => sim.label ?? 'Simulation sans nom'

export interface ComparedRow {
  label: string
  values: string[]
  /** Au moins deux simulations diffèrent sur cette ligne. */
  differs: boolean
}

export function compareSimulations(sims: Simulation[]): { title: string; rows: ComparedRow[] }[] {
  const row = (label: string, read: (sim: Simulation) => string): ComparedRow => {
    const values = sims.map(read)
    return { label, values, differs: new Set(values).size > 1 }
  }
  const codes = [...new Set(sims.flatMap((s) => s.estimate.resources.materials.map((m) => m.code)))]
  return [
    {
      title: 'Maison',
      rows: [
        row('Type de maison', (s) => plans.find((p) => p.name === s.house_model)?.style ?? 'Non précisé'),
        row('Surface habitable', (s) => `${formatNumber(s.surface)} m²`),
        row('Niveaux', (s) => levelsLabel(s.levels)),
        row('Pièces', (s) => String(s.rooms)),
        row('Structure', (s) => constructionLabel(s.construction_type)),
        row('Toiture', (s) => roofLabel(s.roof_type)),
        row('Finition', (s) => finishLabel(s.finish_level)),
        row('Région', (s) => s.region ?? 'Non précisée'),
      ],
    },
    {
      title: 'Estimation',
      rows: [
        row('Budget estimé', (s) => formatAr(s.estimate.cost)),
        row('Coût par m²', (s) => formatAr(s.estimate.cost_per_m2)),
        row('Durée estimée', (s) => `${formatNumber(s.estimate.duration_months)} mois`),
      ],
    },
    {
      title: 'Matériaux',
      rows: codes.map((code) =>
        row(
          sims.flatMap((s) => s.estimate.resources.materials).find((m) => m.code === code)?.label ??
            MATERIAL_LABELS[code] ??
            code,
          (s) => {
            const m = s.estimate.resources.materials.find((x) => x.code === code)
            return m ? `${formatNumber(m.quantity)} ${m.unit}` : '—'
          },
        ),
      ),
    },
  ]
}
