import { useEffect, useRef } from 'react'

import { formatNumber } from '../business/labels'
import { firstStartMonth, isAllowedStartMonth, startMonthError } from './startMonths'
import type { AiCatalog, AiProjectResult } from './types'

/** Après validation, attendre le rendu des messages avant de cibler le premier champ en erreur. */
export function useInvalidFieldFocus(errors: Record<string, string>) {
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    const invalid = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')
    invalid?.focus({ preventScroll: true })
    invalid?.scrollIntoView({ block: 'center' })
  }, [errors])
  return formRef
}

/** Valeurs des variables v2 telles que saisies (texte), indexées par nom de variable. */
export type V2Values = Record<string, string>

/** Les 20 variables des modèles v2, groupées pour la saisie avancée. */
export const V2_SECTIONS: { title: string; fields: string[] }[] = [
  {
    title: 'Maison',
    fields: [
      'surface_habitable_m2',
      'nb_niveaux',
      'nb_chambres',
      'nb_sdb_wc',
      'hauteur_sous_plafond_m',
      'standing',
    ],
  },
  {
    title: 'Terrain et chantier',
    fields: [
      'region',
      'zone_urbaine_rurale',
      'zone_cyclonique',
      'acces_chantier',
      'distance_route_carrossable_m',
      'distance_depot_materiaux_km',
      'nature_sol',
      'mur_soutenement_m2',
      'annee',
      'mois_demarrage',
    ],
  },
  {
    title: 'Construction et équipements',
    fields: ['materiau_mur_principal', 'type_toiture', 'installation_solaire', 'autonomie_eau'],
  },
]

export const V2_FIELDS = V2_SECTIONS.flatMap((section) => section.fields)

/** Les 9 variables essentielles de la simulation classique. */
export const ESSENTIAL_SECTIONS: { title: string; fields: string[] }[] = [
  {
    title: 'Maison',
    fields: ['surface_habitable_m2', 'nb_niveaux', 'nb_chambres', 'nb_sdb_wc', 'standing'],
  },
  {
    title: 'Terrain et construction',
    fields: ['region', 'zone_urbaine_rurale', 'materiau_mur_principal', 'type_toiture'],
  },
]

export const ESSENTIAL_FIELDS = ESSENTIAL_SECTIONS.flatMap((section) => section.fields)

/** Région de la maison de référence du modèle (EXEMPLE de predict.py), proposée dans la simulation. */
export const AI_DEFAULT_REGION = 'Analamanga'

/** Variables oui / non (0 ou 1 dans le modèle). */
export const V2_FLAGS = ['zone_cyclonique']

/** Précisions facultatives (matériau des murs, toiture) : vides par défaut, le type de construction et la toiture décident. */
export const V2_OVERRIDES = ['materiau_mur_principal', 'type_toiture']

/** Pré-remplissage : maison de référence du modèle, visible et modifiable (précisions facultatives : vides). */
export function v2Initial(catalog: AiCatalog, fields: string[], optional: string[] = []): V2Values {
  const values = Object.fromEntries(
    fields.map((f) => [f, optional.includes(f) ? '' : String(catalog.v2_defaults[f] ?? '')]),
  )
  if (fields.includes('annee') && fields.includes('mois_demarrage')) {
    const start = firstStartMonth()
    values.annee = String(start.year)
    values.mois_demarrage = String(start.month)
  }
  return values
}

/** Valeurs envoyées à l'API ; une précision facultative vide n'est pas transmise. */
export function v2Payload(catalog: AiCatalog, values: V2Values): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {}
  for (const [field, raw] of Object.entries(values)) {
    if (V2_FLAGS.includes(field)) out[field] = raw === '1'
    else if (field in catalog.v2_choices || field === 'region') {
      if (raw) out[field] = raw
    } else out[field] = Number(raw.replace(',', '.'))
  }
  return out
}

/** Variables entières du modèle. */
export const V2_INTEGERS = ['annee', 'mois_demarrage', 'nb_niveaux', 'nb_chambres', 'nb_sdb_wc']

const bound = (n: number) => String(n).replace('.', ',')

/** Hypothèses de simulation communes avec _check_layout dans app/ai/schemas.py. */
export function layoutMinimums(levels: number) {
  return {
    nb_chambres: Math.max(1, levels - 1),
    nb_sdb_wc: Math.ceil(levels / 2),
  }
}

// Les plafonds par niveau complètent les bornes du modèle et la surface disponible.
export const roomLimitsPerLevel = { nb_chambres: 5, nb_sdb_wc: 4 }

function levelCaps(levels: number) {
  return {
    nb_chambres: roomLimitsPerLevel.nb_chambres * levels,
    nb_sdb_wc: roomLimitsPerLevel.nb_sdb_wc * levels,
  }
}

export const roomArea = (bedrooms: number, bathrooms: number) => 15 + 9 * bedrooms + 3 * bathrooms

export const COMMON_ROOMS = 2

export function roomBounds(
  catalog: Pick<AiCatalog, 'v2_bounds'>,
  values: V2Values,
  field: 'nb_chambres' | 'nb_sdb_wc',
) {
  const levels = Number(values.nb_niveaux)
  const minimums = layoutMinimums(levels)
  const [lower, upper] = catalog.v2_bounds[field] ?? [1, field === 'nb_chambres' ? 20 : 6]
  const min = Math.max(lower, minimums[field])
  const cap = Math.min(upper, levelCaps(levels)[field])
  const other = field === 'nb_chambres' ? 'nb_sdb_wc' : 'nb_chambres'
  const count = Math.max(minimums[other], Number(values[other]) || 0)
  const surface = Number(values.surface_habitable_m2)
  let max = cap
  while (max >= min && (field === 'nb_chambres' ? roomArea(max, count) : roomArea(count, max)) > surface)
    max--
  return { min, max: Math.max(min, max), unavailable: max < min || surface < Math.max(40, 20 * levels) }
}

/** Proposition modifiable : environ une chambre pour 30 m² habitables, espaces communs inclus. */
export function suggestedBedrooms(catalog: Pick<AiCatalog, 'v2_bounds'>, values: V2Values): string {
  const levels = Number(values.nb_niveaux)
  const surface = Number(values.surface_habitable_m2)
  if (!Number.isInteger(levels) || levels < 1 || levels > 4 || !Number.isFinite(surface)) return ''
  const { max } = roomBounds(catalog, values, 'nb_chambres')
  const perLevel = Math.max(1, Math.min(Math.round(surface / levels / 30), Math.floor(max / levels)))
  return String(perLevel * levels)
}

/**
 * Vérifie les nombres avant l'envoi (vide, entier, bornes du domaine d'entraînement) : chaque
 * erreur est rattachée à son champ, au lieu d'un message du serveur sans nom de champ.
 */
export function v2Errors(catalog: Pick<AiCatalog, 'v2_bounds'>, values: V2Values): Record<string, string> {
  const errors: Record<string, string> = {}
  for (const [field, raw] of Object.entries(values)) {
    const bounds = catalog.v2_bounds[field]
    if (!bounds || V2_FLAGS.includes(field)) continue
    const [min, max] = bounds
    const n = Number(raw.trim().replace(',', '.'))
    if (raw.trim() === '') errors[field] = 'Saisissez une valeur.'
    else if (Number.isNaN(n)) errors[field] = 'Saisissez un nombre.'
    else if (V2_INTEGERS.includes(field) && !Number.isInteger(n))
      errors[field] = 'Saisissez un nombre entier.'
    else if (n < min || n > max)
      errors[field] =
        field === 'annee'
          ? `Saisissez une année entre ${bound(min)} et ${bound(max)}.`
          : `Le modèle accepte de ${bound(min)} à ${bound(max)}.`
  }
  const levels = Number(values.nb_niveaux)
  if (!errors.nb_niveaux && levels >= 1 && levels <= 4) {
    const minimums = layoutMinimums(levels)
    const caps = levelCaps(levels)
    const bedrooms = Number(values.nb_chambres)
    const bathrooms = Number(values.nb_sdb_wc)
    if (!errors.nb_chambres && bedrooms < minimums.nb_chambres)
      errors.nb_chambres = `Pour ${levels} niveaux, prévoyez au moins ${minimums.nb_chambres} chambres.`
    if (!errors.nb_sdb_wc && bathrooms < minimums.nb_sdb_wc)
      errors.nb_sdb_wc = `Pour ${levels} niveaux, prévoyez au moins ${minimums.nb_sdb_wc} salles d’eau.`
    if (!errors.surface_habitable_m2 && !errors.nb_chambres && !errors.nb_sdb_wc) {
      const minimum = Math.max(20 * levels, roomArea(bedrooms, bathrooms))
      if (Number(values.surface_habitable_m2?.replace(',', '.')) < minimum)
        errors.surface_habitable_m2 = `Cette configuration demande au moins ${minimum} m² habitables. Augmentez la surface ou réduisez le nombre de pièces ou de niveaux.`
    }
    if (!errors.nb_chambres && bedrooms > caps.nb_chambres)
      errors.nb_chambres = `Le simulateur accepte au maximum ${caps.nb_chambres} chambres pour cette maison.`
    if (!errors.nb_sdb_wc && bathrooms > caps.nb_sdb_wc)
      errors.nb_sdb_wc = `Le simulateur accepte au maximum ${caps.nb_sdb_wc} salles d’eau pour cette maison.`
  }
  // Même règle que le modèle : un terrain en pente demande un mur de soutènement.
  const slope = ['pente_moyenne', 'pente_forte'].includes(values.nature_sol ?? '')
  if (
    slope &&
    !errors.mur_soutenement_m2 &&
    Number((values.mur_soutenement_m2 ?? '').replace(',', '.')) <= 0
  ) {
    errors.mur_soutenement_m2 = 'Un terrain en pente demande un mur de soutènement (plus de 0 m²).'
  }
  if (
    'annee' in values &&
    'mois_demarrage' in values &&
    !errors.annee &&
    !errors.mois_demarrage &&
    !isAllowedStartMonth(values.annee, values.mois_demarrage)
  ) {
    errors.annee = startMonthError()
  }
  return errors
}

/** Applique à `base` les variables v2 valides présentes dans l'URL (les autres restent ignorées). */
export function applyV2Query(catalog: AiCatalog, params: URLSearchParams, base: V2Values): V2Values {
  const values = { ...base }
  for (const field of V2_FIELDS) {
    const raw = params.get(field)
    if (raw === null) continue
    const value = raw.trim()
    if (validV2Value(catalog, field, value)) values[field] = value
  }
  if (
    'annee' in values &&
    'mois_demarrage' in values &&
    !isAllowedStartMonth(values.annee, values.mois_demarrage)
  ) {
    values.annee = base.annee ?? ''
    values.mois_demarrage = base.mois_demarrage ?? ''
  }
  return values
}

/** Variables v2 préremplies avec la maison de référence, puis celles valides de l'URL. */
export function v2ValuesFromQuery(catalog: AiCatalog, params: URLSearchParams): V2Values {
  return applyV2Query(catalog, params, v2Initial(catalog, V2_FIELDS))
}

/** Encode les variables v2 pour les liens entre simulation classique et avancée. */
export function v2QueryString(values: V2Values, model: string): string {
  return new URLSearchParams({ ...values, modele: model }).toString()
}

function validV2Value(catalog: AiCatalog, field: string, value: string): boolean {
  if (V2_FLAGS.includes(field)) return value === '0' || value === '1'
  if (field === 'region') return catalog.regions.includes(value)
  const choices = catalog.v2_choices[field]
  if (choices) return Object.hasOwn(choices, value)
  if (value === '' || !/^-?\d+(?:[.,]\d+)?$/.test(value)) return false
  const n = Number(value.replace(',', '.'))
  if (!Number.isFinite(n)) return false
  if (V2_INTEGERS.includes(field) && !Number.isInteger(n)) return false
  const bounds = catalog.v2_bounds[field]
  return !bounds || (n >= bounds[0] && n <= bounds[1])
}

/** Durées partielles en jours (gros œuvre et second œuvre sommés sur la durée totale). */
export function aiDurationDetail(r: AiProjectResult): string {
  return `${formatNumber(r.duration_total_days)} jours : gros œuvre ${formatNumber(
    r.duration_structural_days,
  )} j, second œuvre ${formatNumber(r.duration_finishing_days)} j`
}
