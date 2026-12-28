import { useState } from 'react'

import { HOUSE, MODELS } from '../data/house'
import { House } from './House'
import { Example, Section, TabPanel, Tabs } from './ui'

const STATES = {
  '0': {
    house: HOUSE.terrain,
    name: 'Terrain initial',
    tasks: '0 tâche terminée',
    gap: 'Début prévu le 7 juin',
    news: ['Planning communiqué au client', 'Date de début enregistrée'],
  },
  '25': {
    house: HOUSE.fondations,
    name: 'Fondations',
    tasks: '4 tâches terminées',
    gap: 'Conforme au planning',
    news: ['Semelles coulées', '2 photos ajoutées', 'Fouilles terminées'],
  },
  '60': {
    house: HOUSE.murs,
    name: 'Gros œuvre',
    tasks: '9 tâches terminées',
    gap: '2 jours de retard sur les murs',
    news: ['Murs de l’étage terminés', '4 photos ajoutées', 'Observation : pluie, un jour d’arrêt'],
  },
  '100': {
    house: HOUSE.finie,
    name: 'Maison terminée',
    tasks: 'Toutes les tâches sont terminées',
    gap: 'Il reste la réception',
    news: ['Vérifications finales effectuées', 'Réception à valider par le client'],
  },
}
type Key = keyof typeof STATES
const OPTIONS = (['0', '25', '60', '100'] as const).map((value) => ({ value, label: `${value} %` }))

export function TrackingSection() {
  const [value, setValue] = useState<Key>('60')
  const state = STATES[value]
  return (
    <Section
      id="suivi"
      spy="fonctionnalites"
      title="Suivre le chantier de loin"
      text="L’ingénieur note l’avancement et ajoute des photos. Vous les retrouvez dans votre espace. Exemple à quatre moments :"
      aside
    >
      <Tabs
        id="chantier"
        label="Avancement du chantier"
        value={value}
        options={OPTIONS}
        onChange={setValue}
      />
      {/* La maison reste montée : ses parties apparaissent en transition d'un état à l'autre. */}
      <div className="mt-6 grid items-center gap-8 sm:grid-cols-2">
        <House model={MODELS.traditional} stage={state.house} className="h-56 sm:h-72" />
        <TabPanel id="chantier" value={value} className="sm:min-h-52">
          <h3 className="text-title3 font-semibold">{state.name}</h3>
          <p className="text-label-2 mt-1">
            {state.tasks}. {state.gap}.
          </p>
          <ul className="border-separator divide-separator mt-4 divide-y border-y">
            {state.news.map((item) => (
              <li key={item} className="py-2.5">
                {item}
              </li>
            ))}
          </ul>
        </TabPanel>
      </div>
      <div className="mt-4">
        <Example>Données d’exemple. Les pourcentages sont illustratifs.</Example>
      </div>
    </Section>
  )
}
