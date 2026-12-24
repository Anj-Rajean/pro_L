import { today } from '@/lib/format'

const monthFormat = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' })

export function monthLabel(date: string) {
  return date ? monthFormat.format(new Date(date)) : ''
}

// Même horizon que la simulation, mesuré en mois civils à Madagascar.
export function lastStartMonth(now = today()) {
  return String(Number(now.slice(0, 4)) + 3) + now.slice(4, 7)
}

export function startLimitError(value: string, now = today()) {
  const limit = lastStartMonth(now)
  if (value.slice(0, 7) > limit)
    return (
      'Ce démarrage dépasse la limite de 3 ans. Choisissez un mois au plus tard en ' +
      monthLabel(limit + '-01') +
      '.'
    )
}

// L’API attend une date complète, jamais antérieure au jour courant à Madagascar.
export function demandDate(month: string, now = today()) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month) || month < now.slice(0, 7)) return ''
  return month === now.slice(0, 7) ? now : month + '-01'
}

export function simulationStart(details: unknown) {
  if (!details || typeof details !== 'object' || !('annee' in details) || !('mois_demarrage' in details))
    return ''
  return demandDate(String(details.annee) + '-' + String(details.mois_demarrage).padStart(2, '0'))
}
