import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'

import type { AiDetails } from './aiDetails'
import { MONTHS } from './types'

const FOUNDATIONS = [
  { value: 'semelles_isolees', label: 'Semelles isolées' },
  { value: 'semelles_beton_arme', label: 'Semelles en béton armé' },
  { value: 'maconnerie_moellons', label: 'Maçonnerie de moellons' },
  { value: 'plots_beton', label: 'Plots en béton' },
]
const SLOPES = [
  { value: 'plat', label: 'Plat' },
  { value: 'faible', label: 'Pente faible' },
  { value: 'forte', label: 'Pente forte' },
]
const ACCESS = [
  { value: 'facile', label: 'Facile' },
  { value: 'moyenne', label: 'Moyenne' },
  { value: 'difficile', label: 'Difficile' },
]
const UNKNOWN = 'Je ne sais pas'

export function AiDetailsFields({
  value,
  onChange,
}: {
  value: AiDetails
  onChange: (next: AiDetails) => void
}) {
  const set = (key: keyof AiDetails) => (e: { target: { value: string } }) =>
    onChange({ ...value, [key]: e.target.value })
  return (
    <fieldset className="border-separator flex flex-col gap-4 border-t pt-5">
      <legend className="text-headline float-left w-full font-semibold">Précisions facultatives</legend>
      <div>
        <p className="text-footnote text-label-2">
          Utilisées par l’estimation par IA. Si vous ne savez pas, laissez « {UNKNOWN} » : la valeur la plus
          courante sera utilisée et indiquée dans le résultat.
        </p>
      </div>
      <div className="grid gap-5 sm:grid-cols-3">
        <Select
          label="Mois de démarrage"
          placeholder={UNKNOWN}
          options={MONTHS}
          value={value.start_month}
          onChange={set('start_month')}
        />
        <Input
          label="Hauteur sous plafond (m)"
          type="number"
          inputMode="decimal"
          min={2.5}
          max={3.5}
          step={0.05}
          placeholder="Ex. 2,8"
          value={value.floor_height}
          onChange={set('floor_height')}
        />
        <Select
          label="Fondations"
          placeholder={UNKNOWN}
          options={FOUNDATIONS}
          value={value.foundation_type}
          onChange={set('foundation_type')}
        />
        <Select
          label="Pente du terrain"
          placeholder={UNKNOWN}
          options={SLOPES}
          value={value.terrain_slope}
          onChange={set('terrain_slope')}
        />
        <Select
          label="Accessibilité du chantier"
          placeholder={UNKNOWN}
          options={ACCESS}
          value={value.site_accessibility}
          onChange={set('site_accessibility')}
        />
      </div>
    </fieldset>
  )
}
