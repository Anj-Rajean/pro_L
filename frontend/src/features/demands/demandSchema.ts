import { z } from 'zod'

import { today } from '@/lib/format'

import { COMMON_ROOMS } from '../ai/aiDetails'
import { startLimitError } from './demandMonth'
import { demandLayout } from './bedrooms'
import type { Simulation } from '../business/types'
import { characteristicsSchema } from '../business/schemas'

const precisionMessage = 'Deux décimales au maximum.'
const optionalNumber = (schema: z.ZodNumber) =>
  z.union([z.nan(), schema.multipleOf(0.01, precisionMessage)]).transform((v) => (Number.isNaN(v) ? null : v))

const text = z
  .string()
  .refine((v) => !/\p{Cf}|(?![\r\n\t])\p{Cc}/u.test(v), 'Caractères invisibles ou de contrôle interdits.')
  .normalize()
  .trim()
const line = text
  .refine((v) => !/[\r\n]/.test(v), 'Les retours à la ligne ne sont pas autorisés.')
  .overwrite((value) => value.replace(/\s+/g, ' '))

export const MIN_BUDGET = 5_000_000
export const MAX_BUDGET = 10_000_000_000
export const budgetRange = 'De 5 000 000 à 10 000 000 000 Ar.'
export const MAX_LAND_AREA = 5_000

// Arrondi au centime supérieur pour couvrir tout le niveau, même si le total ne se divise pas exactement.
export function minimumLandArea(surface: number, levels: number) {
  return Number.isFinite(surface) && levels > 0
    ? Math.max(20, Math.ceil(Math.round(surface * 100) / levels) / 100)
    : 20
}

export function demandSchemaFor(maxArea: number, source?: Simulation) {
  return characteristicsSchema
    .extend({
      surface: characteristicsSchema.shape.surface.multipleOf(0.01, precisionMessage),
      title: line.min(3, '3 caractères au minimum.').max(120, '120 caractères au maximum.'),
      description: text
        .min(20, 'Décrivez votre projet en 20 caractères au minimum.')
        .max(4000, '4 000 caractères au maximum.'),
      address: line.min(1, 'Ce champ est obligatoire.').max(255, '255 caractères au maximum.'),
      city: line.min(1, 'Ce champ est obligatoire.').max(100, '100 caractères au maximum.'),
      land_area: optionalNumber(
        z
          .number()
          .min(20, '20 m² au minimum.')
          .max(maxArea, maxArea.toLocaleString('fr-FR') + ' m² au maximum.'),
      ),
      budget: optionalNumber(
        z
          .number()
          .min(MIN_BUDGET, 'Le budget minimum est de 5 000 000 Ar.')
          .max(MAX_BUDGET, 'Le budget maximum est de 10 000 000 000 Ar.'),
      ),
      desired_start: z
        .union([z.literal(''), z.iso.date('Date invalide.')])
        .refine((v) => v === '' || v >= today(), 'Cette date est déjà passée.')
        .superRefine((value, ctx) => {
          const message = startLimitError(value)
          if (message) ctx.addIssue({ code: 'custom', message })
        })
        .transform((v) => (v === '' ? null : v)),
    })
    .refine(
      ({ land_area, surface, levels }) => land_area === null || land_area >= minimumLandArea(surface, levels),
      {
        path: ['land_area'],
        error: 'La surface du terrain doit être supérieure ou égale à la surface habitable par niveau.',
      },
    )
    .superRefine(({ surface, levels, rooms }, ctx) => {
      const bedrooms = rooms - COMMON_ROOMS
      const { bounds, minimumSurface } = demandLayout(surface, levels, source)
      const minArea = minimumSurface(Math.max(bounds.min, bedrooms))
      if (bedrooms < bounds.min || bedrooms > bounds.max || surface < minArea)
        ctx.addIssue({
          code: 'custom',
          path: ['rooms'],
          message: bounds.unavailable
            ? 'Surface habitable insuffisante pour cette configuration.'
            : 'Nombre de chambres incompatible avec la surface et les niveaux.',
        })
    })
}
export const demandSchema = demandSchemaFor(MAX_LAND_AREA)
export type DemandFormInput = z.input<typeof demandSchema>
export type DemandFormOutput = z.output<typeof demandSchema>

export const DEMAND_FIELDS = [
  'title',
  'description',
  'address',
  'city',
  'land_area',
  'budget',
  'desired_start',
  'surface',
  'levels',
  'rooms',
  'construction_type',
  'roof_type',
  'finish_level',
  'region',
] as const
