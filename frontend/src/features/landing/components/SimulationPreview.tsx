import { useState, type SyntheticEvent } from 'react'
import { useNavigate } from 'react-router'

import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { MADAGASCAR_REGIONS } from '@/lib/regions'

import {
  CONSTRUCTION_TYPES,
  FINISH_LEVELS,
  finishLabel,
  formatNumber,
  ROOF_TYPES,
  roofLabel,
} from '../../business/labels'
import { simulatedHouse, type Roof } from '../data/house'
import { House } from './House'
import { ctaClass, panelClass } from './styles'
import { Arrow, Section } from './ui'

const DEFAULTS = {
  surface: '120',
  levels: '2',
  rooms: '5',
  construction_type: 'maconnerie_briques',
  roof_type: 'tole',
  finish_level: 'standard',
  region: '',
}
const REGIONS = MADAGASCAR_REGIONS.map((r) => ({ value: r, label: r }))
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Début de la vraie simulation : les valeurs saisies sont transmises au formulaire, qui calcule. */
export function SimulationPreview() {
  const navigate = useNavigate()
  const [values, setValues] = useState(DEFAULTS)
  const field = (name: keyof typeof DEFAULTS) => ({
    name,
    value: values[name],
    onChange: (event: { target: { value: string } }) => setValues({ ...values, [name]: event.target.value }),
  })
  const levels = clamp(Math.round(Number(values.levels)) || 1, 1, 5)
  const surface = clamp(Number(values.surface) || 9, 9, 2000)
  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault()
    void navigate(`/simulation?${new URLSearchParams(values).toString()}`)
  }
  return (
    <Section
      id="simulation"
      title="Votre projet commence ici."
      text="Explorez les possibilités de votre future maison grâce à une simulation adaptée à ses caractéristiques."
    >
      <form
        onSubmit={onSubmit}
        aria-label="Commencer une simulation"
        className={`${panelClass} mt-12 grid grid-cols-1 overflow-hidden lg:grid-cols-2`}
      >
        <div className="p-5 sm:p-8">
          <h3 className="text-title3 mb-5 font-semibold">Votre future maison</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Surface (m²)"
              type="number"
              inputMode="numeric"
              min={9}
              max={2000}
              required
              {...field('surface')}
            />
            <Input
              label="Niveaux"
              type="number"
              inputMode="numeric"
              min={1}
              max={5}
              required
              {...field('levels')}
            />
            <Input
              label="Pièces"
              type="number"
              inputMode="numeric"
              min={1}
              max={40}
              required
              {...field('rooms')}
            />
            <Select label="Structure" options={CONSTRUCTION_TYPES} {...field('construction_type')} />
            <Select label="Toiture" options={ROOF_TYPES} {...field('roof_type')} />
            <Select label="Finition" options={FINISH_LEVELS} {...field('finish_level')} />
            <Select label="Localisation" options={REGIONS} placeholder="Non précisée" {...field('region')} />
          </div>
          <button type="submit" className={`${ctaClass.primary} mt-7 max-sm:w-full`}>
            Simuler mon projet <Arrow />
          </button>
        </div>
        <div className="bg-background border-separator flex flex-col p-5 max-lg:border-t sm:p-8 lg:border-l">
          <h3 className="text-title3 font-semibold">Aperçu du projet</h3>
          <div className="flex min-h-64 flex-1 items-center justify-center py-4">
            <House
              model={simulatedHouse({
                levels,
                size: clamp(Math.sqrt(surface / levels / 60), 0.7, 1.25),
                roof: values.roof_type as Roof,
                structure: values.construction_type,
              })}
              className="h-64 sm:h-80"
            />
          </div>
          <p className="text-body text-center" aria-live="polite">
            {formatNumber(surface)} m², {levels > 1 ? `${levels} niveaux` : '1 niveau'}, toiture{' '}
            {roofLabel(values.roof_type).toLowerCase()}, finition{' '}
            {finishLabel(values.finish_level).toLowerCase()}
          </p>
          <p className="text-footnote text-label-2 mt-2 text-center">
            Illustration indicative. Le budget, la durée et les matériaux sont calculés à l’étape suivante.
          </p>
        </div>
      </form>
    </Section>
  )
}
