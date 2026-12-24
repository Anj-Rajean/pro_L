import { ConstructionSection as Section } from '../business/ConstructionForm'
import { withLevels } from '../architecture/area'
import { type Plan, singleStorey } from '../architecture/models'
import { AreaField, HouseSelect } from '../architecture/HouseFields'
import { Link } from 'react-router'

import { RoomCountField } from '../business/RoomCountField'
import { Input } from '@/components/ui/Input'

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
          ? 'Pour cette pente, complétez les informations de soutènement dans le formulaire détaillé.'
          : errors[field]
      }
    />
  )
  return (
    <div className="grid gap-5">
      <Section number="01" title="Informations générales">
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
                    className={`focus-visible:outline-accent flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl border text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${selected ? 'border-accent bg-accent text-on-accent' : 'border-control bg-surface text-label-2 hover:border-accent hover:bg-accent-soft hover:text-accent'}`}
                  >
                    <svg
                      viewBox="0 0 32 32"
                      className="size-8"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      aria-hidden="true"
                    >
                      <path d="M4 29h24M13 29v-5h6v5" />
                      <path d={`M7 29V${21 - index * 6}h18V29`} />
                      {Array.from({ length: index }, (_, floor) => (
                        <path key={floor} d="M11 18h3m4 0h3" transform={`translate(0 ${-floor * 6})`} />
                      ))}
                    </svg>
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
            <div className="grid gap-2 sm:grid-cols-3">
              {Object.entries(catalog.v2_choices.standing ?? {}).map(([value, label]) => (
                <label
                  key={value}
                  className={`border-separator flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold transition-colors ${values.standing === value ? 'border-accent bg-accent-soft text-accent' : 'hover:border-accent/50'}`}
                >
                  <input
                    type="radio"
                    name="simulation-standing"
                    value={value}
                    checked={values.standing === value}
                    onChange={() => change('standing', value)}
                    className="accent-[var(--c-accent)]"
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

      <Section number="02" title="Construction et terrain">
        <div className="grid gap-5 md:grid-cols-2">
          {v2('materiau_mur_principal', 'Matériau des murs')}
          {v2('type_toiture', 'Toiture')}
          {v2('zone_urbaine_rurale', 'Zone')}
          {v2('acces_chantier', 'Accès chantier')}
          {v2('nature_sol', 'Nature du sol')}
          {v2('distance_depot_materiaux_km', 'Distance d’approvisionnement (km)')}
        </div>
        {errors.mur_soutenement_m2 && (
          <Link
            className="text-accent mt-3 inline-block text-sm font-semibold underline"
            to={`/simulation/ia?${v2QueryString(values, plan.name)}`}
          >
            Préciser le soutènement dans la simulation détaillée
          </Link>
        )}
      </Section>

      <Section number="03" title="Composition de la maison">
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

      <Section number="04" title="Calendrier du chantier">
        <StartMonthPicker
          values={values}
          onChange={(next) => onChange(next, 'annee')}
          error={errors.annee ?? errors.mois_demarrage}
        />
      </Section>
    </div>
  )
}
