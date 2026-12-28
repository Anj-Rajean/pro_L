import { HOUSE } from './house'

/** Les huit étapes du parcours. `house` : état de la maison illustrée. */
export const JOURNEY = [
  {
    id: 'simulation',
    name: 'Simulation',
    text: 'Vous décrivez la maison. Son prix, sa durée et ses matériaux s’affichent aussitôt.',
    house: HOUSE.terrain,
  },
  {
    id: 'demande',
    name: 'Demande',
    text: 'Vous envoyez le projet depuis votre compte et choisissez comment trouver un ingénieur.',
    house: HOUSE.terrain,
  },
  {
    id: 'etude',
    name: 'Étude technique',
    text: 'L’ingénieur visite le terrain et vous dit si la maison peut y être construite.',
    house: HOUSE.plan,
  },
  {
    id: 'devis',
    name: 'Devis',
    text: 'Vous recevez les travaux, les quantités et les prix, ligne par ligne. Vous acceptez, refusez ou demandez une correction.',
    house: HOUSE.plan,
  },
  {
    id: 'planification',
    name: 'Planification',
    text: 'L’ingénieur découpe les travaux en tâches et fixe leur ordre et leurs dates.',
    house: HOUSE.fondations,
  },
  {
    id: 'materiaux',
    name: 'Matériaux',
    text: 'Les quantités prévues et utilisées sont notées côte à côte.',
    house: HOUSE.murs,
  },
  {
    id: 'suivi',
    name: 'Suivi',
    text: 'Vous voyez les tâches finies, les photos du chantier et les retards.',
    house: HOUSE.toiture,
  },
  {
    id: 'reception',
    name: 'Réception',
    text: 'Vous visitez la maison finie, notez vos remarques et validez. L’ingénieur ferme le dossier.',
    house: HOUSE.finie,
  },
] as const

export type JourneyId = (typeof JOURNEY)[number]['id']

/** Lignes du devis d'exemple ; le total est toujours calculé à partir d'elles. */
export const QUOTE_LINES = [
  { name: 'Fondations', quantity: 1, unit: 'forfait', price: 14_400_000 },
  { name: 'Maçonnerie de briques', quantity: 400, unit: 'm²', price: 95_000 },
  { name: 'Charpente et couverture', quantity: 120, unit: 'm²', price: 100_000 },
  { name: 'Finitions', quantity: 100, unit: 'm²', price: 256_000 },
]
export const QUOTE_TOTAL = QUOTE_LINES.reduce((sum, l) => sum + l.quantity * l.price, 0)
