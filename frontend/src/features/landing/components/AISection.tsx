import { ArrowDown, ArrowRight } from 'lucide-react'
import { Fragment, type ReactNode } from 'react'

import { Badge, type BadgeTone } from '@/components/ui/Badge'
import { cn } from '@/lib/cn'

import { formatAr } from '../../business/labels'
import { DEMO_BARS } from '../data/demo'
import { Bar } from './JourneyPreview'
import { order, panelClass } from './styles'
import { Example, Play, Section } from './ui'

/* État réel de chaque estimation dans l'application. À mettre à jour quand un modèle est livré. */
const STATE: Record<'model' | 'rules' | 'soon', { label: string; tone: BadgeTone }> = {
  model: { label: 'Disponible', tone: 'success' },
  rules: { label: 'Calcul par référentiel', tone: 'neutral' },
  soon: { label: 'En préparation', tone: 'warning' },
}

const columns = [55, 80, 40, 95, 65]

const MODELS: {
  title: string
  text: string
  state: keyof typeof STATE
  span: string
  visual: ReactNode
}[] = [
  {
    title: 'Budget global',
    text: 'Coût prévisionnel à partir des caractéristiques de la maison.',
    state: 'model',
    span: 'lg:col-span-7',
    visual: (
      <p className="a-rise text-accent font-display text-[clamp(1.75rem,3.4vw,2.75rem)] font-bold tabular-nums">
        {formatAr(90_000_000)}
      </p>
    ),
  },
  {
    title: 'Durée du projet',
    text: 'Nombre de mois de travaux.',
    state: 'model',
    span: 'lg:col-span-5',
    visual: (
      <div className="grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((m, i) => (
          <span key={m} className="text-caption text-label-2">
            <span className="bg-fill mb-1.5 block h-2.5 overflow-hidden rounded-full">
              <span
                className="a-grow bg-accent block h-full rounded-full"
                style={{ ...order(i * 2), width: m === 5 ? '50%' : '100%' }}
              />
            </span>
            Mois {m}
          </span>
        ))}
      </div>
    ),
  },
  {
    title: 'Matériaux du projet',
    text: 'Ciment, sable, acier, briques, bois, couverture.',
    state: 'rules',
    span: 'lg:col-span-6',
    visual: (
      <div className="flex h-20 items-end gap-3">
        {columns.map((height, i) => (
          <span
            key={height}
            className="a-rise bg-accent flex-1 rounded-t-md"
            style={{ ...order(i), height: `${height}%` }}
          />
        ))}
      </div>
    ),
  },
  {
    title: 'Durée des étapes',
    text: 'Répartition proposée à l’ingénieur.',
    state: 'rules',
    span: 'lg:col-span-3',
    visual: (
      <div className="flex flex-col gap-2">
        {DEMO_BARS.slice(1, 5).map((bar, i) => (
          <Bar key={bar.name} value={bar.length * 2.5} i={i} />
        ))}
      </div>
    ),
  },
  {
    title: 'Durée des tâches',
    text: 'Jours ouvrés par tâche.',
    state: 'rules',
    span: 'lg:col-span-3',
    visual: (
      <div className="flex flex-col gap-2">
        {[35, 70, 50, 90].map((value, i) => (
          <Bar key={value} value={value} i={i} />
        ))}
      </div>
    ),
  },
  {
    title: 'Matériaux nécessaires à chaque tâche',
    text: 'Quantités détaillées tâche par tâche. Aujourd’hui, l’ingénieur peut les saisir.',
    state: 'soon',
    span: 'sm:col-span-2 lg:col-span-12',
    visual: null,
  },
]

const FLOW = [
  ['Caractéristiques du projet', 'Surface, niveaux, structure, finition'],
  ['Calcul prédictif', 'Modèle entraîné ou référentiel de prix'],
  ['Estimation', 'Coût, durée, matériaux'],
  ['Validation de l’ingénieur', 'Uniquement pour un projet réel'],
]

export function AISection() {
  return (
    <Section
      id="intelligence"
      title="L’intelligence au service de votre construction."
      text="IOLTY s’appuie sur l’apprentissage automatique et sur un référentiel de prix pour assister les estimations et aider les ingénieurs à décider."
      className="bg-surface border-separator border-y"
    >
      <Play className="mt-12">
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-12">
          {MODELS.map(({ title, text, state, span, visual }, i) => (
            <li
              key={title}
              className={cn(
                'a-rise border-separator bg-background flex flex-col justify-between gap-6 rounded-[1.5rem] border p-5 sm:p-6',
                span,
              )}
              style={order(i)}
            >
              <div>
                <Badge tone={STATE[state].tone}>{STATE[state].label}</Badge>
                <h3 className="text-title3 mt-3 font-semibold">{title}</h3>
                <p className="text-body text-label-2 mt-1">{text}</p>
              </div>
              {visual ? <div aria-hidden="true">{visual}</div> : null}
            </li>
          ))}
        </ul>
        <div className="mt-3">
          <Example>Graphiques et montant d’exemple</Example>
        </div>
      </Play>
      <Play className={cn(panelClass, 'mt-10 p-5 sm:p-8')}>
        <h3 className="text-title3 font-semibold">Comment une estimation est produite</h3>
        <ol className="mt-6 flex flex-col gap-3 lg:flex-row lg:items-center">
          {FLOW.map(([title, text], i) => (
            <Fragment key={title}>
              <li
                className="a-rise bg-background border-separator flex-1 rounded-2xl border p-4"
                style={order(i * 3)}
              >
                <p className="text-body font-semibold">{title}</p>
                <p className="text-footnote text-label-2 mt-0.5">{text}</p>
              </li>
              {i < FLOW.length - 1 ? (
                <li aria-hidden="true" className="a-fade text-accent self-center" style={order(i * 3 + 2)}>
                  <ArrowRight className="size-5 max-lg:hidden" />
                  <ArrowDown className="size-5 lg:hidden" />
                </li>
              ) : null}
            </Fragment>
          ))}
        </ol>
        <p className="text-body text-label-2 mt-6 max-w-3xl">
          Le modèle entraîné n’est utilisé que s’il fait mieux que le référentiel ; chaque résultat indique la
          méthode employée. Les modèles des matériaux, des étapes et des tâches ne sont pas encore en service.
        </p>
      </Play>
      <p className="border-amber text-headline mt-8 border-l-4 pl-4 font-medium">
        Les estimations sont indicatives et ne remplacent pas l’expertise d’un professionnel.
      </p>
    </Section>
  )
}
