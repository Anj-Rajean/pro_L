import { useState } from 'react'
import type { ControllerRenderProps } from 'react-hook-form'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { today } from '@/lib/format'
import type { DemandFormInput } from './demandSchema'
import { citiesIn } from './cities'
import { demandDate, lastStartMonth, monthLabel, startLimitError } from './demandMonth'

// Localités du référentiel REGIONS de models/ml_complet/relationnel/etapes_ml05.py.
const mainCities = [
  'Antananarivo',
  'Antsirabe',
  'Miarinarivo',
  'Tsiroanomandidy',
  'Ambositra',
  'Fianarantsoa',
  'Toamasina',
  'Fenoarivo Atsinanana',
  'Mananara Avaratra',
  'Ambatondrazaka',
  'Moramanga',
  'Mananjary',
  'Manakara',
  'Farafangana',
  'Sambava',
  'Antalaha',
  'Antsiranana',
  'Nosy Be',
  'Mahajanga',
  'Antsohihy',
  'Maevatanana',
  'Maintirano',
  'Morondava',
  'Toliara',
  'Taolagnaro',
  'Ambovombe',
  'Ihosy',
].sort((a, b) => a.localeCompare(b, 'fr'))
type Props<T extends 'city' | 'desired_start'> = {
  field: ControllerRenderProps<DemandFormInput, T>
  error?: string | undefined
}

export function CityField({ field, error, region }: Props<'city'> & { region: DemandFormInput['region'] }) {
  const regional = citiesIn(region)
  const [custom, setOther] = useState(!region && !!field.value && !mainCities.includes(field.value))
  const other = !region && custom
  const cities = regional ?? mainCities
  const cityOptions = cities.map((value) => ({ value, label: value }))
  if (!region) cityOptions.push({ value: 'other', label: 'Autre ville' })
  // Une ancienne demande peut comporter une localité absente du référentiel.
  if (region && field.value && !cities.includes(field.value))
    cityOptions.unshift({ value: field.value, label: field.value + ' (ancienne saisie)' })
  return (
    <div className="grid min-w-0 content-start gap-3">
      <Select
        label="Ville"
        required
        placeholder="Choisir une ville"
        options={cityOptions}
        value={other ? 'other' : field.value}
        ref={other ? undefined : field.ref}
        onBlur={field.onBlur}
        error={other ? undefined : error}
        onChange={(event) => {
          const value = event.target.value
          setOther(value === 'other')
          field.onChange(value === 'other' ? '' : value)
        }}
      />
      {other && <Input {...field} label="Autre ville" required maxLength={100} error={error} />}
    </div>
  )
}

const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' })
const months = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1).padStart(2, '0'),
  label: monthFormat.format(new Date(Date.UTC(2000, i, 1))),
}))

export function DemandMonthField({ field: { ref, onBlur, onChange, value }, error }: Props<'desired_start'>) {
  const now = today()
  const firstYear = Number(now.slice(0, 4))
  const year = value.slice(0, 4)
  const month = value.slice(5, 7)
  const limit = lastStartMonth(now)
  const warning = startLimitError(value, now)
  const years = Array.from({ length: Number(limit.slice(0, 4)) - firstYear + 1 }, (_, i) => ({
    value: String(firstYear + i),
    label: String(firstYear + i),
  }))
  const available = (y: string) => months.filter((m) => y + '-' + m.value >= now.slice(0, 7))
  return (
    <fieldset className="grid min-w-0 gap-4 sm:col-span-2 sm:grid-cols-2">
      <legend className="mb-3 text-sm font-semibold">Début des travaux souhaité</legend>
      <Select
        label="Année de démarrage"
        placeholder="Non précisée"
        value={years.some((option) => option.value === year) ? year : ''}
        options={years}
        ref={ref}
        onBlur={onBlur}
        error={warning ?? error}
        hint={warning || error ? undefined : 'Jusqu’à ' + monthLabel(limit + '-01') + ' inclus (3 ans).'}
        onChange={(event) => {
          const next = event.target.value
          const options = available(next)
          const choice = options.find((m) => m.value === month) ?? options[0]
          onChange(choice ? demandDate(next + '-' + choice.value, now) : '')
        }}
      />
      <Select
        label="Mois de démarrage"
        placeholder="Non précisé"
        value={month}
        disabled={!year || year > limit.slice(0, 4)}
        options={available(year)}
        onChange={(event) => onChange(demandDate(year + '-' + event.target.value, now))}
      />
    </fieldset>
  )
}
