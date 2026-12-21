import { useState, type SyntheticEvent } from 'react'
import { useNavigate } from 'react-router'

import { HouseIllustration, specOf } from '@/components/house-illustration'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { MADAGASCAR_REGIONS } from '@/lib/regions'

import { suggestedBedrooms, useInvalidFieldFocus, v2Errors } from '../../ai/aiDetails'
import { useAiCatalog } from '../../ai/queries'
import type { AiCatalog } from '../../ai/types'
import {
  CONSTRUCTION_TYPES,
  FINISH_LEVELS,
  finishLabel,
  formatNumber,
  ROOF_TYPES,
  roofLabel,
} from '../../business/labels'
import { ctaClass, panelClass } from './styles'
import { Arrow, Section } from './ui'

const DEFAULTS = {
  surface: '120',
  levels: '2',
  nb_chambres: '',
  construction_type: 'maconnerie_briques',
  roof_type: 'tole',
  finish_level: 'standard',
  region: '',
}
const PREVIEW_BOUNDS = {
  surface_habitable_m2: [40, 500],
  nb_niveaux: [1, 4],
  nb_chambres: [1, 20],
} satisfies AiCatalog['v2_bounds']
const REGIONS = MADAGASCAR_REGIONS.map((r) => ({ value: r, label: r }))
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Début de la vraie simulation : les valeurs saisies sont transmises au formulaire, qui calcule. */
export function SimulationPreview() {
  const navigate = useNavigate()
  const [draft, setValues] = useState(DEFAULTS)
  const [manualBedrooms, setManualBedrooms] = useState(false)
  const { data: catalog } = useAiCatalog()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const formRef = useInvalidFieldFocus(errors)
  const bathrooms = String(catalog?.v2_defaults.nb_sdb_wc ?? 3)
  const bounds = { ...PREVIEW_BOUNDS, ...catalog?.v2_bounds }
  const values = manualBedrooms
    ? draft
    : {
        ...draft,
        nb_chambres: suggestedBedrooms(
          { v2_bounds: bounds },
          {
            surface_habitable_m2: draft.surface,
            nb_niveaux: draft.levels,
            nb_sdb_wc: bathrooms,
          },
        ),
      }
  const [minSurface, maxSurface] = bounds.surface_habitable_m2
  const [minLevels, maxLevels] = bounds.nb_niveaux
  const [minBedrooms, maxBedrooms] = bounds.nb_chambres
  const field = (name: keyof typeof DEFAULTS) => ({
    name,
    value: values[name],
    onChange: (event: { target: { value: string } }) => {
      if (name === 'nb_chambres') setManualBedrooms(true)
      setValues({ ...draft, [name]: event.target.value })
    },
  })
  const levels = clamp(Math.round(Number(values.levels)) || minLevels, minLevels, maxLevels)
  const surface = clamp(Number(values.surface) || minSurface, minSurface, maxSurface)
  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault()
    const problems = v2Errors(
      { v2_bounds: bounds },
      {
        surface_habitable_m2: values.surface,
        nb_niveaux: values.levels,
        nb_chambres: values.nb_chambres,
        nb_sdb_wc: bathrooms,
      },
    )
    setErrors(problems)
    if (Object.keys(problems).length) return
    const params = new URLSearchParams(values)
    if (!manualBedrooms) params.delete('nb_chambres')
    void navigate(`/simulation?${params.toString()}`)
  }
  return (
    <Section
      id="simulation"
      title="Votre projet commence ici."
      text="Explorez les possibilités de votre future maison grâce à une simulation adaptée à ses caractéristiques."
    >
      <form
        ref={formRef}
        noValidate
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
              inputMode="decimal"
              step="any"
              min={minSurface}
              max={maxSurface}
              error={errors.surface_habitable_m2}
              required
              {...field('surface')}
            />
            <Input
              label="Niveaux"
              type="number"
              inputMode="numeric"
              min={minLevels}
              max={maxLevels}
              error={errors.nb_niveaux}
              required
              {...field('levels')}
            />
            <Input
              label="Chambres"
              type="number"
              inputMode="numeric"
              min={minBedrooms}
              max={maxBedrooms}
              hint={`${bathrooms} salles d’eau et WC par défaut, modifiables à l’étape suivante.`}
              error={errors.nb_chambres}
              required
              {...field('nb_chambres')}
            />
            <Select
              label="Type de construction"
              options={CONSTRUCTION_TYPES}
              {...field('construction_type')}
            />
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
            <HouseIllustration
              {...specOf({ ...values, surface, levels })}
              size="large"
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
