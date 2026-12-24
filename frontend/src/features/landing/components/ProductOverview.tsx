import { Calculator, CalendarRange, Eye, SlidersHorizontal } from 'lucide-react'

import { order } from './styles'
import { Play, Section } from './ui'

const ITEMS = [
  {
    icon: Calculator,
    title: 'Estimer',
    text: 'Anticipez votre budget et vos besoins.',
  },
  {
    icon: CalendarRange,
    title: 'Planifier',
    text: 'Organisez chaque étape de construction.',
  },
  {
    icon: Eye,
    title: 'Suivre',
    text: 'Visualisez l’évolution réelle des travaux.',
  },
  {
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
      text="Retrouvez vos estimations, vos devis et le planning du chantier dans un même dossier."
    >
      <Play className="mt-14">
        <ul className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {ITEMS.map(({ icon: Icon, title, text }, i) => (
            <li key={title} className="a-rise border-separator border-t pt-6" style={order(i)}>
              <Icon className="text-accent size-6" strokeWidth={1.6} aria-hidden="true" />
              <h3 className="text-title3 mt-5 font-semibold">{title}</h3>
              <p className="text-body text-label-2 mt-1.5">{text}</p>
            </li>
          ))}
        </ul>
      </Play>
    </Section>
  )
}
