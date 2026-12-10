/** Précisions facultatives propres aux modèles d'IA ; vides, elles sont complétées et signalées. */
export interface AiDetails {
  start_month: string
  floor_height: string
  foundation_type: string
  terrain_slope: string
  site_accessibility: string
}

export const AI_DETAILS_EMPTY: AiDetails = {
  start_month: '',
  floor_height: '',
  foundation_type: '',
  terrain_slope: '',
  site_accessibility: '',
}

/** Valeurs envoyées à l'API : un champ vide n'est pas transmis. */
export function aiDetailsPayload(d: AiDetails): Record<string, string | number> {
  const out: Record<string, string | number> = {}
  if (d.start_month) out.start_month = Number(d.start_month)
  const height = Number(d.floor_height.replace(',', '.'))
  if (d.floor_height.trim() && !Number.isNaN(height)) out.floor_height = height
  for (const key of ['foundation_type', 'terrain_slope', 'site_accessibility'] as const) {
    if (d[key]) out[key] = d[key]
  }
  return out
}
