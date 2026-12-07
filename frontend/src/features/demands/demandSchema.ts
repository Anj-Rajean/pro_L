import { z } from 'zod'

import { today } from '@/lib/format'

import { characteristicsSchema } from '../business/schemas'

const optionalNumber = (min: number, minMessage: string) =>
  z.union([z.nan(), z.number().min(min, minMessage)]).transform((v) => (Number.isNaN(v) ? null : v))

export const demandSchema = characteristicsSchema.extend({
  title: z.string().trim().min(3, '3 caractères au minimum.').max(120, '120 caractères au maximum.'),
  description: z
    .string()
    .trim()
    .min(20, 'Décrivez votre projet en 20 caractères au minimum.')
    .max(4000, '4 000 caractères au maximum.'),
  address: z.string().trim().min(1, 'Ce champ est obligatoire.').max(255, '255 caractères au maximum.'),
  city: z.string().trim().min(1, 'Ce champ est obligatoire.').max(100, '100 caractères au maximum.'),
  land_area: optionalNumber(20, '20 m² au minimum.'),
  budget: optionalNumber(1, 'Le budget doit être positif.'),
  desired_start: z
    .string()
    .refine((v) => v === '' || v >= today(), 'Cette date est déjà passée.')
    .transform((v) => (v === '' ? null : v)),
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
