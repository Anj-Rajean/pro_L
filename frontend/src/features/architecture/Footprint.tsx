import { layout, type plans } from './models'

/** Emprise indicative des ailes habitables, conservant le rapport largeur / profondeur. */
export function Footprint({ plan }: { plan: (typeof plans)[number] }) {
  const wings = layout(plan, plan.surface, plan.levels, plan.ratio)
  const extent = Math.max(...wings.flatMap(({ x, z, w, d }) => [Math.abs(x) + w / 2, Math.abs(z) + d / 2]))
  return (
    <svg className="footprint" viewBox="-25 -25 50 50" aria-hidden="true">
      <path
        d="M-22-17H22M-22 17H22M-17-22V22M17-22V22"
        stroke="currentColor"
        strokeWidth=".5"
        strokeDasharray="2 2"
        opacity=".5"
      />
      <g transform={'scale(' + String(18 / extent) + ')'}>
        {wings.map(({ x, z, w, d, n }, i) => (
          <rect
            key={i}
            x={x - w / 2}
            y={z - d / 2}
            width={w}
            height={d}
            fill="currentColor"
            fillOpacity={n === 1 ? 0.14 : 0.36}
            stroke="currentColor"
            strokeWidth="1.3"
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </g>
    </svg>
  )
}
