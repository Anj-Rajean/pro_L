import { useRef } from 'react'
import { createPortal } from 'react-dom'

import { cn } from '@/lib/cn'
import { gsap, onReducedMotion, prefersReducedMotion, useGSAP } from '@/lib/motion'

/* Plan décoratif, dans un repère de 1200 × 800 : 80 unités = 1 m, axes posés sur la trame de 20. */
const AXES_X = [100, 300, 600, 900, 1100]
const AXES_Y = [40, 240, 440, 640]
const METRE = 80

/** Murs, interrompus au droit des portes et des fenêtres. */
const WALLS = [
  // Façades
  'M96 40H160M240 40H400M500 40H700M800 40H960M1040 40H1104',
  'M1100 40V100M1100 180V300M1100 380V500M1100 580V640',
  'M1104 640H1040M960 640H820M680 640H480M420 640H260M180 640H96',
  'M100 640V580M100 500V380M100 300V180M100 100V40',
  // Cloisons
  'M100 240H220M280 240H520M580 240H600',
  'M300 40V240M600 40V240M900 40V140M900 200V440',
  'M600 240H660M720 240H1100',
  'M300 440V640M100 440H200M260 440H300',
  'M600 440H740M800 440H1100M600 440V520M600 580V640',
].flatMap((d) => d.split(/(?=M)/))

/** Fenêtres (double trait), portes (vantail et débattement) et escalier. */
const DETAILS = [
  ...[160, 400, 700, 960].map((x, i) => {
    const w = [80, 100, 100, 80][i]
    return `M${x} 37h${w}M${x} 43h${w}`
  }),
  ...[180, 680, 960].map((x, i) => {
    const w = [80, 140, 80][i]
    return `M${x} 637h${w}M${x} 643h${w}`
  }),
  ...[100, 1100].flatMap((x) => [100, 300, 500].map((y) => `M${x - 3} ${y}v80M${x + 3} ${y}v80`)),
  'M420 640V580A60 60 0 0 1 480 640',
  'M220 240V180A60 60 0 0 1 280 240',
  'M520 240V180A60 60 0 0 1 580 240',
  'M660 240V180A60 60 0 0 1 720 240',
  'M900 140H840A60 60 0 0 0 900 200',
  'M200 440V500A60 60 0 0 0 260 440',
  'M740 440V500A60 60 0 0 0 800 440',
  'M600 520H660A60 60 0 0 1 600 580',
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `M${920 + i * 20} 260V340`),
  'M920 300H1070M1062 294L1070 300L1062 306',
].flatMap((d) => d.split(/(?=M)/))

const metres = (length: number) => (length / METRE).toFixed(2).replace('.', ',')
const pairs = (axes: number[]) => axes.slice(1).map((end, i) => [axes[i] ?? 0, end] as const)

function Bubble({ x, y, label }: { x: number; y: number; label: string | number }) {
  return (
    <g>
      <circle cx={x} cy={y} r={13} fill="none" stroke="currentColor" />
      <text x={x} y={y} dy="0.35em" fontSize={12}>
        {label}
      </text>
    </g>
  )
}

/**
 * Plan de construction décoratif : trame, axes cotés et maison qui se dessine.
 * Si l'utilisateur a demandé moins d'animations, le plan est affiché terminé.
 */
function PlanDrawing({ className }: { className?: string }) {
  const ref = useRef<SVGSVGElement>(null)
  useGSAP(
    () => {
      if (prefersReducedMotion()) return
      const draw = {
        strokeDashoffset: 0,
        duration: 0.55,
        ease: 'power1.inOut',
        stagger: { amount: 0.32 },
        clearProps: 'strokeDashoffset,strokeDasharray',
      }
      const timeline = gsap
        .timeline()
        .set('[data-draw]', { strokeDasharray: '1 2', strokeDashoffset: 1 })
        .from('[data-axes]', { opacity: 0, duration: 0.42, clearProps: 'opacity' }, 0)
        .to('[data-draw="mur"]', draw, 0)
        .to('[data-draw="detail"]', draw, 0.3)
        .from(
          '[data-note]',
          { opacity: 0, duration: 0.3, stagger: { amount: 0.2 }, clearProps: 'opacity' },
          0.7,
        )
      return onReducedMotion(() => {
        timeline.progress(1)
      })
    },
    { scope: ref },
  )

  return (
    <svg
      ref={ref}
      aria-hidden="true"
      data-testid="fond-plan"
      viewBox="0 0 1200 800"
      preserveAspectRatio="xMinYMax slice"
      className={cn(
        'plan-background text-accent pointer-events-none inset-0 size-full print:hidden',
        className,
      )}
    >
      <defs>
        <pattern id="plan-trame" y={40} width={100} height={100} patternUnits="userSpaceOnUse">
          <path
            d="M20 0V100M40 0V100M60 0V100M80 0V100M0 20H100M0 40H100M0 60H100M0 80H100"
            className="stroke-separator"
            strokeWidth={0.5}
            opacity={0.5}
          />
          <path d="M0 0V100M0 0H100" className="stroke-separator" strokeWidth={1.5} />
        </pattern>
      </defs>
      <rect width={1200} height={800} fill="url(#plan-trame)" />

      <g data-axes>
        <g stroke="currentColor" strokeDasharray="18 5 3 5" opacity={0.3}>
          {AXES_X.map((x) => (
            <path key={x} d={`M${x} 0V692`} />
          ))}
          {AXES_Y.map((y) => (
            <path key={y} d={`M43 ${y}H1200`} />
          ))}
        </g>
        <g opacity={0.6} className="plan-notes max-md:hidden">
          {AXES_X.map((x, i) => (
            <Bubble key={x} x={x} y={705} label={'ABCDE'.charAt(i)} />
          ))}
          {AXES_Y.map((y, i) => (
            <Bubble key={y} x={30} y={y} label={i + 1} />
          ))}
        </g>
      </g>

      <g data-plan fill="none" stroke="currentColor">
        <g strokeWidth={8} opacity={0.15}>
          {WALLS.map((d) => (
            <path key={d} d={d} pathLength={1} data-draw="mur" />
          ))}
        </g>
        <g strokeWidth={1.2} opacity={0.3}>
          {DETAILS.map((d) => (
            <path key={d} d={d} pathLength={1} data-draw="detail" />
          ))}
        </g>
        <g opacity={0.5} className="plan-notes max-md:hidden">
          {pairs(AXES_X).map(([a, b]) => (
            <g key={a} data-note>
              <path d={`M${a} 670H${b}M${a - 5} 675l10 -10M${b - 5} 675l10 -10`} />
              <text x={(a + b) / 2} y={664} fontSize={11}>
                {metres(b - a)}
              </text>
            </g>
          ))}
        </g>
      </g>
    </svg>
  )
}

/**
 * Plan en fond de page. Placé dans `body` : l'animation d'entrée de la page (transform)
 * décalerait un élément fixe.
 */
export function GridBackground() {
  return createPortal(<PlanDrawing className="fixed -z-10 opacity-30" />, document.body)
}
