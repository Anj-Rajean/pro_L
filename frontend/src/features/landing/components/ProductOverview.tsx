import { Calculator, CalendarRange, Eye, SlidersHorizontal } from 'lucide-react'

import { MODELS } from '../data/house'
import { House } from './House'
import { order } from './styles'
import { Play, Section } from './ui'

const ITEMS = [
  { model: MODELS.patio, icon: Calculator, title: 'Estimer', text: 'Anticipez votre budget et vos besoins.' },
  {
    model: MODELS.cube,
    icon: CalendarRange,
    title: 'Planifier',
    text: 'Organisez chaque étape de construction.',
  },
  { model: MODELS.pilotis, icon: Eye, title: 'Suivre', text: 'Visualisez l’évolution réelle des travaux.' },
  {
    model: MODELS.longere,
    icon: SlidersHorizontal,
    title: 'Maîtriser',
    text: 'Identifiez les écarts et les retards.',
  },
]

export function ProductOverview() {
  return (
    <Section
      id="a-propos"
      spy="a-propos"
      title="Tout votre projet. Au même endroit."
      text="De l’idée initiale à la remise des clés, IOLTY centralise les informations, les estimations, les décisions techniques et le suivi de votre construction."
    >
      <Play className="mt-14">
        <ul className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {ITEMS.map(({ model, icon: Icon, title, text }, i) => (
            <li key={title} className="a-rise" style={order(i)}>
              <House model={model} className="border-separator-strong mb-5 h-52 border-b pb-4" />
              <Icon className="text-accent size-6" strokeWidth={1.6} aria-hidden="true" />
              <h3 className="text-title3 mt-4 font-semibold">{title}</h3>
              <p className="text-body text-label-2 mt-1.5">{text}</p>
            </li>
          ))}
        </ul>
      </Play>
    </Section>
  )
}
