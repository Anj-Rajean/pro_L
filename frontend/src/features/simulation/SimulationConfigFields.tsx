import { ConstructionSection as Section } from '../business/ConstructionForm'
import { withLevels } from '../architecture/area'
import { type Plan, singleStorey } from '../architecture/models'
import { AreaField, HouseSelect } from '../architecture/HouseFields'
import { Link } from 'react-router'

import { RoomCountField } from '../business/RoomCountField'
import { Input } from '@/components/ui/Input'
import { choiceClass } from '@/components/ui/Button'

import { V2Field } from '../ai/AiDetailsFields'
import { StartMonthPicker } from '../ai/StartMonthPicker'
import { roomBounds, v2QueryString, type V2Values } from '../ai/aiDetails'
import type { AiCatalog } from '../ai/types'

type Props = {
  plan: Plan
  setPlan: (plan: Plan) => void
  totalFields: string[]
  catalog: AiCatalog
  values: V2Values
  errors: Record<string, string>
  onChange: (next: V2Values, field?: string) => void
  projectName: string
  onProjectNameChange: (name: string) => void
  projectNameError: string | null
}

function RangeField({
  catalog,
  field,
  label,
  values,
  errors,
  onChange,
  uniform,
}: Pick<Props, 'catalog' | 'values' | 'errors' | 'onChange'> & {
  field: 'nb_chambres' | 'nb_sdb_wc'
  label: string
  uniform: boolean
}) {
  return (
    <RoomCountField
      label={label}
      unit={field === 'nb_chambres' ? 'chambre' : 'salle d’eau'}
      levels={Number(values.nb_niveaux)}
      uniform={uniform}
      bounds={roomBounds(catalog, values, field)}
      total={values[field] ?? ''}
      error={errors[field]}
      onChange={(total) => onChange({ ...values, [field]: total }, field)}
    />
  )
}

export function SimulationConfigFields({
  plan,
  setPlan,
  totalFields,
  catalog,
  values,
  errors,
  onChange,
  projectName,
  onProjectNameChange,
  projectNameError,
}: Props) {
  const levels = Number(values.nb_niveaux)

  const change = (field: string, value: string) => {
    const next: V2Values = field === 'nb_niveaux' ? withLevels(values, value) : { ...values, [field]: value }
    if (field === 'nb_niveaux') {
      for (const key of ['nb_chambres', 'nb_sdb_wc']) {
        const total = values[key]
        if (total && !totalFields.includes(key)) next[key] = String((Number(total) / levels) * Number(value))
      }
    }
    onChange(next, field)
  }
  const v2 = (field: string, label?: string) => (
    <V2Field
      key={field}
      catalog={catalog}
      field={field}
      label={label}
      values={values}
      onChange={(next) => onChange(next, field)}
      error={
        field === 'nature_sol' && errors.mur_soutenement_m2
          ? 'Cette pente demande un mur de soutènement. Décrivez-le dans la simulation détaillée.'
          : errors[field]
      }
    />
  )
  return (
    <div className="grid gap-5">
      <Section title="Informations générales">
        <div className="grid gap-5 md:grid-cols-2">
          <Input
            label="Nom du projet"
            required
            value={projectName}
            onChange={(e) => onProjectNameChange(e.target.value)}
            error={projectNameError ?? undefined}
            maxLength={120}
          />
          {v2('region', 'Région du chantier')}
          <div className="md:col-span-2">
            <HouseSelect
              plan={plan}
              onChange={(p) => {
                setPlan(p)
                if (singleStorey(p)) change('nb_niveaux', '1')
              }}
            />
          </div>
          <AreaField
            slider
            values={values}
            error={errors.surface_habitable_m2}
            onChange={(v) => change('surface_habitable_m2', v)}
          />
          <fieldset className="min-w-0" disabled={singleStorey(plan)}>
            <legend className="text-label-2 text-footnote mb-1.5 font-medium">Nombre de niveaux</legend>
            <div className="grid grid-cols-4 gap-2">
              {['RDC', 'R+1', 'R+2', 'R+3'].map((label, index) => {
                const selected = levels === index + 1
                return (
                  <button
                    key={label}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => change('nb_niveaux', String(index + 1))}
                    className={choiceClass(selected)}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
            {errors.nb_niveaux ? (
              <p className="text-danger text-footnote mt-1" role="alert">
                {errors.nb_niveaux}
              </p>
            ) : null}
          </fieldset>
          <fieldset className="md:col-span-2">
            <legend className="text-label-2 text-footnote mb-2 font-medium">Standing de construction</legend>
            <div className="flex flex-wrap gap-x-8">
              {Object.entries(catalog.v2_choices.standing ?? {}).map(([value, label]) => (
                <label key={value} className="flex min-h-11 cursor-pointer items-center gap-2">
                  <input
                    type="radio"
                    name="simulation-standing"
                    value={value}
                    checked={values.standing === value}
                    onChange={() => change('standing', value)}
                  />
                  {label}
                </label>
              ))}
            </div>
            {errors.standing ? (
              <p className="text-danger text-footnote mt-1" role="alert">
                {errors.standing}
              </p>
            ) : null}
          </fieldset>
        </div>
      </Section>

      <Section title="Construction et terrain">
        <div className="grid gap-5 md:grid-cols-2">
          {v2('materiau_mur_principal', 'Matériau des murs')}
          {v2('type_toiture', 'Toiture')}
          {v2('zone_urbaine_rurale', 'Zone')}
          {v2('acces_chantier', 'Accès au chantier')}
          {v2('nature_sol', 'Nature du sol')}
          {v2('distance_depot_materiaux_km', 'Distance du dépôt de matériaux (km)')}
        </div>
        {errors.mur_soutenement_m2 && (
          <Link
            className="text-accent mt-3 inline-block text-sm font-semibold underline"
            to={`/simulation/ia?${v2QueryString(values, plan.name)}`}
          >
            Décrire le mur de soutènement
          </Link>
        )}
      </Section>

      <Section title="Composition de la maison">
        <div className="grid gap-5 md:grid-cols-2">
          <RangeField
            catalog={catalog}
            field="nb_chambres"
            uniform={!totalFields.includes('nb_chambres')}
            label="Chambres"
            values={values}
            errors={errors}
            onChange={onChange}
          />
          <RangeField
            catalog={catalog}
            field="nb_sdb_wc"
            uniform={!totalFields.includes('nb_sdb_wc')}
            label="Salles d’eau et WC"
            values={values}
            errors={errors}
            onChange={onChange}
          />
        </div>
      </Section>

      <Section title="Calendrier du chantier">
        <StartMonthPicker
          values={values}
          onChange={(next) => onChange(next, 'annee')}
          error={errors.annee ?? errors.mois_demarrage}
        />
      </Section>
    </div>
  )
}
