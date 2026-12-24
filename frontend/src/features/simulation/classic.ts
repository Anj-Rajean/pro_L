import {
  AI_DEFAULT_REGION,
  COMMON_ROOMS,
  V2_FIELDS,
  applyV2Query,
  suggestedBedrooms,
  v2Initial,
  v2Payload,
  type V2Values,
} from '../ai/aiDetails'
import type { AiCatalog } from '../ai/types'
import { plans, preset } from '../architecture/models'
import { characteristicsFromParams, type CharacteristicsForm } from '../business/schemas'

const CLASSIC_WALL_TO_V2: Record<string, string> = {
  maconnerie_briques: 'brique_cuite',
  beton_arme: 'parpaing_creux',
  bois: 'brique_cuite',
  mixte: 'brique_cuite',
}
const CLASSIC_ROOF_TO_V2: Record<string, string> = {
  tole: 'tole_bac_prelaquee',
  tuiles: 'tuile',
  dalle: 'dalle_beton',
}
const V2_WALL_TO_CLASSIC: Record<string, string> = {
  brique_cuite: 'maconnerie_briques',
  parpaing_creux: 'beton_arme',
}
const V2_ROOF_TO_CLASSIC: Record<string, string> = {
  tole_bac_prelaquee: 'tole',
  tole_galva: 'tole',
  tuile: 'tuiles',
  dalle_beton: 'dalle',
}

/** Valeurs initiales de la simulation classique : modèle choisi, anciens liens, puis variables v2 explicites. */
export function classicInitial(
  catalog: AiCatalog,
  params: URLSearchParams,
): { values: V2Values; auto: boolean; suggestBedrooms: boolean } {
  let values = v2Initial(catalog, V2_FIELDS)
  const model = plans.find((plan) => plan.name === params.get('modele'))
  const legacy = characteristicsFromParams(params)
  if (!model && !legacy) {
    // Valeurs de départ du configurateur, toujours bornées par le catalogue du modèle installé.
    const within = (field: string, wanted: number) => {
      const [min, max] = catalog.v2_bounds[field] ?? [wanted, wanted]
      return String(Math.min(max, Math.max(min, wanted)))
    }
    values = {
      ...values,
      surface_habitable_m2: within('surface_habitable_m2', 125),
      nb_niveaux: within('nb_niveaux', 4),
      nb_sdb_wc: within('nb_sdb_wc', 4),
      hauteur_sous_plafond_m: within('hauteur_sous_plafond_m', 2.4),
      standing: catalog.v2_choices.standing?.haut_standing ? 'haut_standing' : (values.standing ?? ''),
    }
  }
  if (model) {
    values = {
      ...classicToV2(values, preset(model, AI_DEFAULT_REGION)),
      nb_chambres: String(model.beds),
    }
  }
  if (legacy) values = classicToV2(values, legacy)
  values = applyV2Query(catalog, params, values)
  const explicit = params.get('nb_chambres')?.trim() === values.nb_chambres
  const suggestBedrooms = !model && !(legacy && params.has('rooms')) && !explicit
  if (suggestBedrooms) values.nb_chambres = suggestedBedrooms(catalog, values)
  return { values, auto: legacy !== null, suggestBedrooms }
}

/** Enregistrement compatible avec `/simulations` : caractéristiques classiques + paramètres IA. */
export function classicSimulationInput(catalog: AiCatalog, values: V2Values) {
  const payload = v2Payload(catalog, values)
  const region = typeof payload.region === 'string' && payload.region ? payload.region : AI_DEFAULT_REGION
  const wall =
    typeof payload.materiau_mur_principal === 'string' ? payload.materiau_mur_principal : 'brique_cuite'
  const roof = typeof payload.type_toiture === 'string' ? payload.type_toiture : 'tole_bac_prelaquee'
  const details: Record<string, string | number | boolean> = {}
  for (const field of catalog.v2_detail_fields) {
    const value = payload[field]
    if (value !== undefined) details[field] = value
  }
  const surface = Number(payload.surface_habitable_m2)
  return {
    surface,
    levels: Number(payload.nb_niveaux),
    // Ne compter les deux pièces supplémentaires que dans la limite classique de 4 m² par pièce.
    rooms: Math.min(Math.floor(surface / 4), Number(payload.nb_chambres) + COMMON_ROOMS),
    construction_type: V2_WALL_TO_CLASSIC[wall] ?? 'maconnerie_briques',
    roof_type: V2_ROOF_TO_CLASSIC[roof] ?? 'tole',
    finish_level: typeof payload.standing === 'string' ? payload.standing : 'standard',
    region,
    ai_parameters: { region, materiau_mur_principal: wall, type_toiture: roof, details },
  }
}

function classicToV2(base: V2Values, classic: CharacteristicsForm): V2Values {
  return {
    ...base,
    surface_habitable_m2: String(classic.surface),
    nb_niveaux: String(classic.levels),
    nb_chambres: String(classic.rooms),
    standing: classic.finish_level,
    region: classic.region || AI_DEFAULT_REGION,
    materiau_mur_principal: CLASSIC_WALL_TO_V2[classic.construction_type] ?? 'brique_cuite',
    type_toiture: CLASSIC_ROOF_TO_V2[classic.roof_type] ?? 'tole_bac_prelaquee',
  }
}
