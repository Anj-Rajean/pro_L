import type { BadgeTone } from '@/components/ui/Badge'

const ariary = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 })
const decimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 })

/** Montant en Ariary : « 1 250 000 Ar ». */
export function formatAr(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : `${ariary.format(value)} Ar`
}

export function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined ? '—' : decimal.format(value)
}

export function formatPercent(value: number): string {
  return `${ariary.format(value)} %`
}

export const CONSTRUCTION_TYPES = [
  { value: 'maconnerie_briques', label: 'Briques cuites' },
  { value: 'beton_arme', label: 'Parpaings' },
  { value: 'bois', label: 'Ossature bois' },
] as const

// Seuls les dossiers historiques peuvent conserver le type mixte.
export const HISTORICAL_CONSTRUCTION_TYPES = [
  ...CONSTRUCTION_TYPES,
  { value: 'mixte', label: 'Mixte briques et béton (ancien)' },
] as const

export const ROOF_TYPES = [
  { value: 'tole', label: 'Tôle' },
  { value: 'tuiles', label: 'Tuiles' },
  { value: 'dalle', label: 'Toiture-terrasse (dalle)' },
] as const

export const FINISH_LEVELS = [
  { value: 'economique', label: 'Économique' },
  { value: 'standard', label: 'Standard' },
  { value: 'haut_standing', label: 'Haut standing' },
] as const

function lookup(options: readonly { value: string; label: string }[], value: string): string {
  return options.find((o) => o.value === value)?.label ?? value
}

export const constructionLabel = (v: string) => lookup(HISTORICAL_CONSTRUCTION_TYPES, v)
/** 1 niveau : plain-pied ; 2 niveaux : R+1… */
export const levelsLabel = (levels: number): string => (levels === 1 ? 'Plain-pied' : `R+${levels - 1}`)
export const roofLabel = (v: string) => lookup(ROOF_TYPES, v)
export const finishLabel = (v: string) => lookup(FINISH_LEVELS, v)

export const MATERIAL_LABELS: Record<string, string> = {
  ciment: 'Ciment',
  sable: 'Sable',
  gravillon: 'Gravillons',
  acier: 'Acier pour béton armé',
  briques: 'Briques',
  tole: 'Tôles de couverture',
  bois: 'Bois de charpente',
}

export type StatusDef = { label: string; tone: BadgeTone }

export const DEMAND_STATUS: Record<string, StatusDef> = {
  soumise: { label: 'Soumise', tone: 'info' },
  affectee: { label: 'Ingénieur affecté', tone: 'accent' },
  etude: { label: 'Étude en cours', tone: 'warning' },
  faisable: { label: 'Faisable', tone: 'success' },
  non_faisable: { label: 'Non faisable', tone: 'danger' },
  devis: { label: 'Devis transmis', tone: 'warning' },
  acceptee: { label: 'Devis accepté', tone: 'success' },
  annulee: { label: 'Annulée', tone: 'neutral' },
}

export const QUOTE_STATUS: Record<string, StatusDef> = {
  verification: { label: 'Vérification interne', tone: 'warning' },
  pret: { label: 'Prêt à transmettre', tone: 'success' },
  brouillon: { label: 'Brouillon', tone: 'neutral' },
  envoye: { label: 'En attente de réponse', tone: 'warning' },
  accepte: { label: 'Accepté', tone: 'success' },
  refuse: { label: 'Refusé', tone: 'danger' },
  revision_demandee: { label: 'Révision demandée', tone: 'accent' },
  retire: { label: 'Retiré', tone: 'neutral' },
  remplace: { label: 'Remplacé', tone: 'neutral' },
  expire: { label: 'Expiré', tone: 'danger' },
}

export const PROJECT_STATUS: Record<string, StatusDef> = {
  annule: { label: 'Annulé', tone: 'danger' },
  planifie: { label: 'Planifié', tone: 'neutral' },
  en_cours: { label: 'En cours', tone: 'accent' },
  suspendu: { label: 'Suspendu', tone: 'warning' },
  termine: { label: 'Travaux achevés', tone: 'success' },
  receptionne: { label: 'Réceptionné', tone: 'success' },
  cloture: { label: 'Clôturé', tone: 'neutral' },
}

export const TASK_STATUS: Record<string, StatusDef> = {
  a_faire: { label: 'À faire', tone: 'neutral' },
  en_cours: { label: 'En cours', tone: 'accent' },
  terminee: { label: 'Terminée', tone: 'success' },
  bloquee: { label: 'Bloquée', tone: 'danger' },
}

export const PRIORITY: Record<string, StatusDef> = {
  faible: { label: 'Faible', tone: 'neutral' },
  normale: { label: 'Normale', tone: 'neutral' },
  elevee: { label: 'Élevée', tone: 'warning' },
  urgente: { label: 'Urgente', tone: 'danger' },
}
export const PRIORITY_OPTIONS = Object.entries(PRIORITY).map(([value, { label }]) => ({ value, label }))

export const PREDICTION_STATUS: Record<string, StatusDef> = {
  proposee: { label: 'À valider', tone: 'warning' },
  validee: { label: 'Validée', tone: 'success' },
  rejetee: { label: 'Rejetée', tone: 'neutral' },
}

export function statusOf(map: Record<string, StatusDef>, status: string): StatusDef {
  return map[status] ?? { label: status, tone: 'neutral' }
}

export const QUOTE_UNITS = [
  'm²',
  'm³',
  'ml',
  'kg',
  't',
  'u',
  'ens',
  'forfait',
  'jour',
  'h',
  'sac',
  'l',
] as const

export type RoomUnit = 'chambre' | 'salle d’eau' | 'pièce'
export function roomCalculation(total: number, levels: number, unit: RoomUnit) {
  const perLevel = total / levels
  const plural = unit === 'salle d’eau' ? 'salles d’eau' : unit + 's'
  const count = (n: number) => String(n) + ' ' + (n === 1 ? unit : plural)
  return (
    count(perLevel) + ' × ' + String(levels) + (levels === 1 ? ' niveau' : ' niveaux') + ' = ' + count(total)
  )
}
