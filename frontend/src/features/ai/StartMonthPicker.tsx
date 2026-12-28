import { SelectControl } from '@/components/ui/Select'
import { choiceClass } from '@/components/ui/Button'

import type { V2Values } from './aiDetails'
import { currentStartMonth, startMonths, startMonthOffset } from './startMonths'

const MONTH_FORMAT = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' })

export function StartMonthPicker({
  values,
  onChange,
  error,
}: {
  values: V2Values
  onChange: (next: V2Values) => void
  error?: string | undefined
}) {
  const options = startMonths()
  const currentYear = currentStartMonth().year
  const selectedYear = Number(values.annee) || currentYear
  const yearOptions = Array.from({ length: 4 }, (_, index) => currentYear + index)
  const selectedMonths = options.filter((option) => option.year === selectedYear)
  const horizon = startMonthOffset(selectedYear, Number(values.mois_demarrage))

  const changeYear = (year: number) => {
    const candidates = options.filter((option) => option.year === year && option.available)
    const sameMonth = candidates.find((option) => option.month === Number(values.mois_demarrage))
    const chosen = sameMonth ?? candidates[0]
    if (chosen) onChange({ ...values, annee: String(year), mois_demarrage: String(chosen.month) })
  }

  return (
    <fieldset className="min-w-0 sm:col-span-2">
      <legend className="text-label-2 text-footnote mb-2 font-medium">Date de démarrage du chantier</legend>
      <p className="text-label-3 text-footnote mb-3">Dans les trois ans qui viennent.</p>
      <label className="text-label-2 text-footnote mb-3 flex max-w-xs flex-col gap-1.5 font-medium">
        Année de démarrage
        <SelectControl value={selectedYear} onChange={(event) => changeYear(Number(event.target.value))}>
          {yearOptions.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </SelectControl>
      </label>
      <div role="group" aria-label="Mois de démarrage" className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {selectedMonths.map((option) => {
          const selected = option.month === Number(values.mois_demarrage)
          const monthLabel = MONTH_FORMAT.format(new Date(Date.UTC(option.year, option.month - 1, 1)))
          return (
            <button
              key={option.month}
              type="button"
              disabled={!option.available}
              aria-pressed={selected}
              onClick={() =>
                onChange({ ...values, annee: String(option.year), mois_demarrage: String(option.month) })
              }
              className={choiceClass(selected, 'capitalize')}
            >
              {monthLabel}
            </button>
          )
        })}
      </div>
      {error ? (
        <p className="text-danger text-footnote mt-2" role="alert">
          {error}
        </p>
      ) : null}
      {horizon > 24 && horizon <= 36 ? (
        <p className="text-warning mt-3 text-sm" role="status">
          Au-delà de 24 mois, le résultat est moins sûr : les modèles n’ont pas de données aussi loin.
        </p>
      ) : horizon >= 0 && horizon <= 24 ? (
        <p className="text-accent text-footnote mt-3" role="status">
          Le calcul est prévu pour un début dans les 24 mois.
        </p>
      ) : null}
      <p className="text-label-3 text-footnote mt-3">
        Les prix sont en ariary de 2026, même pour un chantier plus tardif.
      </p>
    </fieldset>
  )
}
