import { HOUSE } from './house'

/** Les huit étapes du parcours. `house` : état de la maison illustrée. */
export const JOURNEY = [
  {
    id: 'simulation',
    name: 'Simulation',
    title: 'Imaginez votre projet.',
    text: 'Renseignez les caractéristiques de votre future maison et obtenez une estimation du coût, de la durée et des matériaux.',
    house: HOUSE.terrain,
  },
  {
    id: 'demande',
    name: 'Demande',
    title: 'Donnez vie à votre idée.',
    text: 'Soumettez votre demande de construction depuis votre compte. Un ingénieur vous est ensuite attribué.',
    house: HOUSE.terrain,
  },
  {
    id: 'etude',
    name: 'Étude technique',
    title: 'Vérifiez la faisabilité.',
    text: 'L’ingénieur planifie la visite du terrain, complète les caractéristiques techniques et se prononce sur la faisabilité.',
    house: HOUSE.plan,
  },
  {
    id: 'devis',
    name: 'Devis',
    title: 'Comprenez votre budget.',
    text: 'Consultez un devis détaillé : prestations, quantités et prix unitaires. Vous l’acceptez, le refusez ou demandez une révision.',
    house: HOUSE.plan,
  },
  {
    id: 'planification',
    name: 'Planification',
    title: 'Organisez chaque étape.',
    text: 'L’ingénieur structure le projet en étapes, tâches et sous-tâches, définit les dépendances et calcule le planning prévisionnel.',
    house: HOUSE.fondations,
  },
  {
    id: 'materiaux',
    name: 'Matériaux',
    title: 'Anticipez vos besoins.',
    text: 'Identifiez les matériaux nécessaires et comparez les quantités prévues aux quantités réellement utilisées.',
    house: HOUSE.murs,
  },
  {
    id: 'suivi',
    name: 'Suivi',
    title: 'Gardez une vision claire de vos travaux.',
    text: 'Consultez l’avancement des tâches, les photographies du chantier, les observations et les écarts par rapport au planning.',
    house: HOUSE.toiture,
  },
  {
    id: 'reception',
    name: 'Réception',
    title: 'Votre projet devient réalité.',
    text: 'À la fin des travaux, vous validez la réception et pouvez y joindre vos remarques. L’ingénieur clôture ensuite le projet.',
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
