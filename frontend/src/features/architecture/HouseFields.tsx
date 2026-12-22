import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import type { V2Values } from '../ai/aiDetails'
import { plans, selectedPlan, singleStorey, type Plan } from './models'

import { perFloor, totalArea } from './area'
export function HouseSelect({ plan, onChange }: { plan: Plan; onChange: (plan: Plan) => void }) {
  return (
    <Select
      label="Type de maison"
      options={plans.map((p) => ({ label: p.style, value: p.name }))}
      value={plan.name}
      onChange={(e) => onChange(selectedPlan(e.target.value))}
      hint={singleStorey(plan) ? 'RDC uniquement' : undefined}
    />
  )
}
export function AreaField({
  values,
  onChange,
  error,
  slider = false,
}: {
  values: V2Values
  onChange: (value: string) => void
  error?: string | undefined
  slider?: boolean
}) {
  const levels = Number(values.nb_niveaux)
  const area = perFloor(values)
  const total = Number(values.surface_habitable_m2?.replace(',', '.'))
  const update = (value: string) => onChange(totalArea(value, levels))
  return (
    <div className="min-w-0">
      <Input
        label="Surface habitable par niveau (m²)"
        type="number"
        inputMode="decimal"
        step="any"
        min={40 / levels}
        max={500 / levels}
        required
        value={area}
        onChange={(e) => update(e.target.value)}
        error={error}
        hint="Niveaux identiques, de 40 à 500 m² au total."
      />
      {slider && (
        <input
          aria-label="Ajuster surface habitable par niveau"
          className="mt-3 w-full cursor-pointer accent-[var(--c-accent)]"
          type="range"
          min={Math.ceil(40 / levels)}
          max={Math.floor(500 / levels)}
          value={Number(area)}
          onChange={(e) => update(e.target.value)}
        />
      )}
      <p
        aria-live="polite"
        className="bg-accent-soft text-accent text-footnote mt-2 rounded-xl px-3 py-2 font-semibold tabular-nums"
      >
        Surface habitable totale ·{' '}
        {area
          ? `${Number(area).toLocaleString('fr-FR')} × ${levels} = ${total.toLocaleString('fr-FR')} m²`
          : '—'}
      </p>
    </div>
  )
}
