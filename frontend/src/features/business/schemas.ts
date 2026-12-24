import { z } from 'zod'

import { MADAGASCAR_REGIONS } from '@/lib/validation'

export const MAX_ROOMS = 40

const num = (label: string) => z.number({ error: `${label} : saisissez un nombre.` })

/** Mêmes bornes que l'API et la base (CHECK). */
export const characteristicsSchema = z.object({
  house_model: z.string().optional(),
  surface: num('Surface').min(9, '9 m² au minimum.').max(2000, '2 000 m² au maximum.'),
  levels: num('Niveaux').int('Nombre entier.').min(1, '1 niveau au minimum.').max(5, '5 niveaux au maximum.'),
  rooms: num('Pièces')
    .int('Nombre entier.')
    .min(1, '1 pièce au minimum.')
    .max(MAX_ROOMS, '40 pièces au maximum.'),
  construction_type: z.enum(['maconnerie_briques', 'beton_arme', 'bois', 'mixte'], {
    error: 'Choisissez un type de construction.',
  }),
  roof_type: z.enum(['tole', 'tuiles', 'dalle'], { error: 'Choisissez un type de toiture.' }),
  finish_level: z.enum(['economique', 'standard', 'haut_standing']),
  region: z.union([z.literal(''), z.enum(MADAGASCAR_REGIONS)]),
})

export type CharacteristicsForm = z.infer<typeof characteristicsSchema>

export const CHARACTERISTICS_DEFAULTS: CharacteristicsForm = {
  surface: 100,
  levels: 1,
  rooms: 5,
  construction_type: 'maconnerie_briques',
  roof_type: 'tole',
  finish_level: 'standard',
  region: '',
}

export const CHARACTERISTIC_FIELDS = [
  'surface',
  'levels',
  'rooms',
  'construction_type',
  'roof_type',
  'finish_level',
  'region',
] as const

export function characteristicsPayload(values: CharacteristicsForm) {
  return {
    ...values,
    house_model: values.house_model ?? null,
    region: values.region === '' ? null : values.region,
  }
}

/** Valeurs transmises par l'accueil (`/simulation?surface=…`) ; null si absentes ou invalides. */
export function characteristicsFromParams(params: URLSearchParams): CharacteristicsForm | null {
  if (!params.has('surface')) return null
  const given = Object.fromEntries(params)
  // Les anciens liens mixtes utilisaient la brique cuite pour le calcul IA.
  if (given.construction_type === 'mixte') given.construction_type = 'maconnerie_briques'
  const parsed = characteristicsSchema.safeParse({
    ...CHARACTERISTICS_DEFAULTS,
    ...given,
    surface: Number(given.surface),
    levels: Number(given.levels ?? CHARACTERISTICS_DEFAULTS.levels),
    rooms: Number(given.rooms ?? CHARACTERISTICS_DEFAULTS.rooms),
  })
  return parsed.success ? parsed.data : null
}
