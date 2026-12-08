import { Check } from 'lucide-react'
import { useState } from 'react'

import { useAuth } from '@/lib/auth'

import { DEMAND_STATUS, PREDICTION_STATUS, PROJECT_STATUS, QUOTE_STATUS } from '../../business/labels'
import { StatusBadge } from '../../business/StatusBadge'
import { panelClass } from './styles'
import { Cta, Example, Section, TabPanel, Tabs } from './ui'

const badge = (map: Parameters<typeof StatusBadge>[0]['map'], status: string) => (
  <StatusBadge map={map} status={status} />
)

const SPACES = {
  client: {
    title: 'Votre maison, en toute visibilité.',
    items: [
      'Création des demandes',
      'Consultation des devis',
      'Suivi des travaux',
      'Consultation du planning',
      'Photographies',
      'Notifications',
    ],
    note: null,
    rows: [
      ['Demande de construction', badge(DEMAND_STATUS, 'acceptee')],
      ['Devis, version 2', badge(QUOTE_STATUS, 'accepte')],
      ['Maison de démonstration', badge(PROJECT_STATUS, 'en_cours')],
    ],
  },
  ingenieur: {
    title: 'Pilotez vos projets avec précision.',
    items: [
      'Traitement des demandes',
      'Études techniques',
      'Élaboration des devis',
      'Création des étapes et tâches',
      'Planification CPM',
      'Gestion des matériaux du projet',
      'Suivi des travaux',
      'Validation des estimations',
    ],
    note: 'Les comptes ingénieur sont créés sur invitation de l’administrateur.',
    rows: [
      ['Demande attribuée', badge(DEMAND_STATUS, 'etude')],
      ['Planning proposé', badge(PREDICTION_STATUS, 'proposee')],
      ['Maison de démonstration', badge(PROJECT_STATUS, 'en_cours')],
    ],
  },
  admin: {
    title: 'Supervisez votre plateforme.',
    items: [
      'Gestion des utilisateurs',
      'Autorisations',
      'Catalogues',
      'Statistiques',
      'Sécurité',
      'Journal d’audit',
    ],
    note: 'Espace réservé aux responsables de la plateforme.',
    rows: [
      ['Demande à affecter', badge(DEMAND_STATUS, 'soumise')],
      ['Rôles et permissions', 'Matrice'],
      ['Référentiel d’estimation', 'Catalogue'],
    ],
  },
} as const
type Space = keyof typeof SPACES
const OPTIONS: { value: Space; label: string }[] = [
  { value: 'client', label: 'Client' },
  { value: 'ingenieur', label: 'Ingénieur' },
  { value: 'admin', label: 'Administrateur' },
]

export function UserSpacesSection() {
  const { user } = useAuth()
  const [space, setSpace] = useState<Space>('client')
  const { title, items, note, rows } = SPACES[space]
  return (
    <Section id="espaces" title="Une plateforme. Des expériences adaptées.">
      <Tabs
        id="espace"
        label="Profil"
        value={space}
        options={OPTIONS}
        onChange={setSpace}
        className="mt-10"
      />
      <TabPanel id="espace" value={space} className="mt-8 lg:min-h-96">
        <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-20">
          <div>
            <h3 className="text-[clamp(1.5rem,2.6vw,2rem)] leading-tight font-semibold">{title}</h3>
            <ul className="mt-6 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
              {items.map((item) => (
                <li key={item} className="text-body flex gap-2.5">
                  <Check className="text-accent mt-0.5 size-4.5 shrink-0" aria-hidden="true" />
                  {item}
                </li>
              ))}
            </ul>
            {note ? <p className="text-footnote text-label-2 mt-6">{note}</p> : null}
            <div className="mt-8">
              {space === 'client' && !user ? <Cta to="/inscription">Créer mon compte</Cta> : null}
              {space === 'ingenieur' ? (
                <Cta to="/#fonctionnalites" variant="secondary">
                  Découvrir l’espace ingénieur
                </Cta>
              ) : null}
            </div>
          </div>
          <div>
            <div aria-hidden="true" className={`${panelClass} p-5 sm:p-7`}>
              <p className="text-headline font-semibold">Mon espace</p>
              <ul className="divide-separator mt-3 divide-y">
                {rows.map(([name, state]) => (
                  <li key={name} className="text-body flex min-h-14 items-center justify-between gap-4">
                    {name}
                    <span className="text-label-2">{state}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="mt-2 px-2">
              <Example />
            </div>
          </div>
        </div>
      </TabPanel>
    </Section>
  )
}
