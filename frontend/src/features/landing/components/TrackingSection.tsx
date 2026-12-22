import { Camera, Check, Clock } from 'lucide-react'
import { useState } from 'react'

import { HOUSE, MODELS } from '../data/house'
import { House } from './House'
import { panelClass } from './styles'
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
    gap: 'Travaux achevés',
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
      title="Votre chantier, même à distance."
      text="Retrouvez l’évolution de votre construction, les photographies des travaux et les informations communiquées par votre ingénieur."
      className="bg-surface border-separator border-y"
    >
      <div className="mt-12 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <img
          src="/images/maison-moderne.webp"
          alt="Maison contemporaine blanche à toit plat, avec bardage en bois"
          width={1000}
          height={1000}
          loading="lazy"
          decoding="async"
          className="h-64 w-full rounded-[1.5rem] object-cover sm:h-96 lg:h-full lg:max-h-[38rem]"
        />
        <div className={`${panelClass} p-5 sm:p-8`}>
          <Tabs
            id="chantier"
            label="Avancement du chantier"
            value={value}
            options={OPTIONS}
            onChange={setValue}
          />
          {/* La maison reste montée : ses parties apparaissent en transition d'un état à l'autre. */}
          <House model={MODELS.traditional} stage={state.house} className="mx-auto my-4 h-52 sm:h-64" />
          <TabPanel id="chantier" value={value} className="min-h-52">
            <h3 className="text-title3 font-semibold">{state.name}</h3>
            <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2">
              <ul className="text-body flex flex-col gap-3">
                <li className="flex gap-2.5">
                  <Check className="text-accent mt-0.5 size-4.5 shrink-0" aria-hidden="true" /> {state.tasks}
                </li>
                <li className="flex gap-2.5">
                  <Clock className="text-accent mt-0.5 size-4.5 shrink-0" aria-hidden="true" /> {state.gap}
                </li>
              </ul>
              <div>
                <p className="text-footnote text-label-2 mb-2 flex items-center gap-2 font-medium">
                  <Camera className="size-4" aria-hidden="true" /> Activités récentes
                </p>
                <ul className="text-body divide-separator divide-y">
                  {state.news.map((item) => (
                    <li key={item} className="py-1.5">
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </TabPanel>
          <Example>Données d’exemple. Les pourcentages sont illustratifs.</Example>
        </div>
      </div>
    </Section>
  )
}
