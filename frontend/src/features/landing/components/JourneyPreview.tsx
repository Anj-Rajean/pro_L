import { Check } from 'lucide-react'
import type { ReactNode } from 'react'

import { Badge } from '@/components/ui/Badge'
import { cn } from '@/lib/cn'

import { DEMAND_STATUS, formatAr, formatNumber, PROJECT_STATUS, QUOTE_STATUS } from '../../business/labels'
import { StatusBadge } from '../../business/StatusBadge'
import { DEMO_BARS, DEMO_MATERIALS } from '../data/demo'
import { QUOTE_LINES, QUOTE_TOTAL, type JourneyId } from '../data/journey'
import { order } from './styles'

function Head({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <p className="text-headline font-semibold">{title}</p>
      {children}
    </div>
  )
}

function Pairs({ items }: { items: [string, string][] }) {
  return (
    <dl className="divide-separator divide-y">
      {items.map(([label, value], i) => (
        <div key={label} className="a-rise text-body flex justify-between gap-4 py-2" style={order(i)}>
          <dt className="text-label-2">{label}</dt>
          <dd className="text-right font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  )
}

function Checks({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-col gap-2.5">
      {items.map((item, i) => (
        <li key={item} className="a-rise text-body flex items-center gap-3" style={order(i * 2)}>
          <span className="bg-accent text-on-accent flex size-5 shrink-0 items-center justify-center rounded-full">
            <Check className="size-3" strokeWidth={3} />
          </span>
          {item}
        </li>
      ))}
    </ul>
  )
}

export function Bar({ value, over, i = 0 }: { value: number; over?: boolean; i?: number }) {
  return (
    <span className="bg-fill block h-2 overflow-hidden rounded-full">
      <span
        className={cn('a-grow block h-full rounded-full', over ? 'bg-danger' : 'bg-accent')}
        style={{ ...order(i), width: `${Math.min(100, value)}%` }}
      />
    </span>
  )
}

/** Barres des étapes du projet d'exemple. */
export function MiniGantt() {
  return (
    <div className="flex flex-col gap-2.5">
      {DEMO_BARS.map((bar, i) => (
        <div key={bar.name} className="text-footnote grid grid-cols-[6.5rem_1fr] items-center">
          <span>{bar.name}</span>
          <span className="bg-fill/60 relative h-4 rounded-full">
            <span
              className="a-grow bg-accent absolute inset-y-0 rounded-full"
              style={{ ...order(i * 2), left: `${bar.start}%`, width: `${Math.max(3, bar.length)}%` }}
            />
          </span>
        </div>
      ))}
    </div>
  )
}

const PREVIEWS: Record<JourneyId, () => ReactNode> = {
  simulation: () => (
    <>
      <Head title="Ma simulation" />
      <Pairs
        items={[
          ['Surface', '100 m²'],
          ['Niveaux', '1'],
          ['Construction', 'Maçonnerie de briques'],
          ['Finition', 'Standard'],
        ]}
      />
      <p
        className="a-rise bg-accent-soft mt-3 flex items-center justify-between rounded-xl p-3"
        style={order(6)}
      >
        <span className="text-footnote text-label-2">Coût estimé</span>
        <span className="text-headline font-semibold tabular-nums">{formatAr(90_000_000)}</span>
      </p>
    </>
  ),
  demande: () => (
    <>
      <Head title="Maison à Ivato">
        <span className="a-rise" style={order(8)}>
          <StatusBadge map={DEMAND_STATUS} status="soumise" />
        </span>
      </Head>
      <Pairs
        items={[
          ['Terrain', '400 m²'],
          ['Budget prévu', formatAr(95_000_000)],
          ['Début souhaité', 'Juin'],
        ]}
      />
      <p className="a-rise text-body mt-3 flex items-center justify-between gap-3" style={order(12)}>
        <span className="text-label-2">Ingénieur (profil fictif)</span>
        <StatusBadge map={DEMAND_STATUS} status="affectee" />
      </p>
    </>
  ),
  etude: () => (
    <>
      <Head title="Étude technique">
        <span className="a-rise" style={order(9)}>
          <StatusBadge map={DEMAND_STATUS} status="faisable" />
        </span>
      </Head>
      <Checks
        items={['Visite du terrain', 'Nature du sol', 'Accès au chantier', 'Caractéristiques techniques']}
      />
    </>
  ),
  devis: () => (
    <>
      <Head title="Devis">
        <StatusBadge map={QUOTE_STATUS} status="envoye" />
      </Head>
      <Pairs
        items={QUOTE_LINES.map((l) => [
          `${l.name}, ${formatNumber(l.quantity)} ${l.unit}`,
          formatAr(l.quantity * l.price),
        ])}
      />
      <p
        className="a-rise border-separator-strong text-headline mt-1 flex justify-between border-t pt-3 font-semibold"
        style={order(6)}
      >
        Total <span className="text-accent tabular-nums">{formatAr(QUOTE_TOTAL)}</span>
      </p>
    </>
  ),
  planification: () => (
    <>
      <Head title="Planning prévisionnel" />
      <MiniGantt />
    </>
  ),
  materiaux: () => (
    <>
      <Head title="Matériaux" />
      <ul className="flex flex-col gap-3">
        {DEMO_MATERIALS.slice(0, 4).map((m, i) => (
          <li key={m.name}>
            <p className="text-footnote mb-1.5 flex justify-between">
              <span className="font-medium">{m.name}</span>
              <span className="text-label-2 tabular-nums">
                {formatNumber(m.used)} / {formatNumber(m.planned)} {m.unit}
              </span>
            </p>
            <Bar value={(m.used / m.planned) * 100} i={i * 2} />
          </li>
        ))}
      </ul>
    </>
  ),
  suivi: () => (
    <>
      <Head title="Avancement">
        <Badge tone="accent">En cours</Badge>
      </Head>
      <Bar value={75} />
      <div className="mt-4">
        <Checks items={['Murs terminés', 'Charpente posée', 'Photos du chantier ajoutées']} />
      </div>
    </>
  ),
  reception: () => (
    <>
      <Head title="Réception">
        <span className="a-rise" style={order(9)}>
          <StatusBadge map={PROJECT_STATUS} status="receptionne" />
        </span>
      </Head>
      <Checks
        items={['Travaux achevés à 100 %', 'Réception validée par le client', 'Remarques enregistrées']}
      />
    </>
  ),
}

export function JourneyPreview({ id }: { id: JourneyId }) {
  return PREVIEWS[id]()
}
