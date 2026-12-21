import { z } from 'zod'

import { today } from '@/lib/format'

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

export const MAX_BUDGET = 9_999_999_999_999.99
export const MAX_LAND_AREA = 1_000_000
export const MAX_START = '2100-12-31'

export const demandSchema = characteristicsSchema
  .extend({
    surface: characteristicsSchema.shape.surface.multipleOf(0.01, precisionMessage),
    title: line.min(3, '3 caractères au minimum.').max(120, '120 caractères au maximum.'),
    description: text
      .min(20, 'Décrivez votre projet en 20 caractères au minimum.')
      .max(4000, '4 000 caractères au maximum.'),
    address: line.min(1, 'Ce champ est obligatoire.').max(255, '255 caractères au maximum.'),
    city: line.min(1, 'Ce champ est obligatoire.').max(100, '100 caractères au maximum.'),
    land_area: optionalNumber(
      z.number().min(20, '20 m² au minimum.').max(MAX_LAND_AREA, '1 000 000 m² au maximum.'),
    ),
    budget: optionalNumber(
      z
        .number()
        .positive('Le budget doit être positif.')
        .max(MAX_BUDGET, '9 999 999 999 999,99 Ar au maximum.'),
    ),
    desired_start: z
      .union([z.literal(''), z.iso.date('Date invalide.')])
      .refine((v) => v === '' || v >= today(), 'Cette date est déjà passée.')
      .refine((v) => v <= MAX_START, 'Choisissez une date au plus tard le 31 décembre 2100.')
      .transform((v) => (v === '' ? null : v)),
  })
  .refine(
    ({ land_area, surface, levels }) =>
      land_area === null || Math.round(surface * 100) <= Math.round(land_area * 100) * levels,
    {
      path: ['land_area'],
      error: 'La surface habitable dépasse la surface du terrain multipliée par le nombre de niveaux.',
    },
  )
  // Garde-fou de cohérence du formulaire, pas une norme de construction.
  .refine(({ surface, rooms }) => surface >= rooms * 4, {
    path: ['rooms'],
    error: 'Prévoyez au moins 4 m² par pièce ou ajustez le nombre de pièces.',
  })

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
