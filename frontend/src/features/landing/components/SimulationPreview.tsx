import { withLevels, levelOptions } from '../../architecture/area'
import { useState, type SyntheticEvent } from 'react'
import { useNavigate } from 'react-router'

import { HousePreview } from '../../architecture/HousePreview'
import { AreaField, HouseSelect } from '../../architecture/HouseFields'
import { defaultPlan, singleStorey } from '../../architecture/models'
import { toOptions } from '../../ai/types'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { MADAGASCAR_REGIONS } from '@/lib/regions'

import { suggestedBedrooms, useInvalidFieldFocus, v2Errors } from '../../ai/aiDetails'
import { useAiCatalog } from '../../ai/queries'
import type { AiCatalog } from '../../ai/types'
import { FINISH_LEVELS } from '../../business/labels'
import { ctaClass, panelClass } from './styles'
import { Arrow, Section } from './ui'

const DEFAULTS = {
  surface_habitable_m2: '120',
  nb_niveaux: '2',
  nb_chambres: '',
  materiau_mur_principal: 'brique_cuite',
  type_toiture: 'tole_bac_prelaquee',
  standing: 'standard',
  region: '',
}
const PREVIEW_BOUNDS = {
  surface_habitable_m2: [40, 500],
  nb_niveaux: [1, 4],
  nb_chambres: [1, 20],
} satisfies AiCatalog['v2_bounds']
const REGIONS = MADAGASCAR_REGIONS.map((r) => ({ value: r, label: r }))

/** Début de la vraie simulation : les valeurs saisies sont transmises au formulaire, qui calcule. */
export function SimulationPreview() {
  const navigate = useNavigate()
  const [plan, setPlan] = useState(defaultPlan)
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
            surface_habitable_m2: draft.surface_habitable_m2,
            nb_niveaux: draft.nb_niveaux,
            nb_sdb_wc: bathrooms,
          },
        ),
      }
  const [minBedrooms, maxBedrooms] = bounds.nb_chambres
  const field = (name: keyof typeof DEFAULTS) => ({
    name,
    value: values[name],
    onChange: (event: { target: { value: string } }) => {
      if (name === 'nb_chambres') setManualBedrooms(true)
      setValues({ ...draft, [name]: event.target.value })
    },
  })
  function changeLevels(levels: string) {
    setValues({ ...draft, ...withLevels(draft, levels) })
  }
  const onSubmit = (event: SyntheticEvent) => {
    event.preventDefault()
    const problems = v2Errors(
      { v2_bounds: bounds },
      {
        surface_habitable_m2: values.surface_habitable_m2,
        nb_niveaux: values.nb_niveaux,
        nb_chambres: values.nb_chambres,
        nb_sdb_wc: bathrooms,
      },
    )
    setErrors(problems)
    if (Object.keys(problems).length) return
    const { surface_habitable_m2: surface, nb_niveaux: levels, ...details } = values
    const params = new URLSearchParams({ surface, levels, ...details, modele: plan.name })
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
            <HouseSelect
              plan={plan}
              onChange={(p) => {
                setPlan(p)
                if (singleStorey(p)) changeLevels('1')
              }}
            />
            <Select
              label="Nombre de niveaux"
              options={levelOptions}
              disabled={singleStorey(plan)}
              value={values.nb_niveaux}
              onChange={(e) => changeLevels(e.target.value)}
              error={errors.nb_niveaux}
            />
            <AreaField
              values={values}
              error={errors.surface_habitable_m2}
              onChange={(value) => setValues({ ...draft, surface_habitable_m2: value })}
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
              label="Matériau des murs"
              options={toOptions(
                catalog?.v2_choices.materiau_mur_principal ?? {
                  brique_cuite: 'Brique cuite',
                  parpaing_creux: 'Parpaing creux',
                },
              )}
              {...field('materiau_mur_principal')}
            />
            <Select
              label="Toiture"
              options={toOptions(
                catalog?.v2_choices.type_toiture ?? {
                  tole_bac_prelaquee: 'Tôle bac prélaquée',
                  tole_galva: 'Tôle galvanisée',
                  tuile: 'Tuile',
                  dalle_beton: 'Dalle béton',
                },
              )}
              {...field('type_toiture')}
            />
            <Select label="Finition" options={FINISH_LEVELS} {...field('standing')} />
            <Select label="Localisation" options={REGIONS} placeholder="Non précisée" {...field('region')} />
          </div>
          <button type="submit" className={`${ctaClass.primary} mt-7 max-sm:w-full`}>
            Simuler mon projet <Arrow />
          </button>
        </div>
        <div className="bg-background border-separator flex flex-col p-5 max-lg:border-t sm:p-8 lg:border-l">
          <h3 className="text-title3 font-semibold">Aperçu du projet</h3>
          <div className="my-auto py-4">
            <HousePreview plan={plan} values={values} />
          </div>
        </div>
      </form>
    </Section>
  )
}
