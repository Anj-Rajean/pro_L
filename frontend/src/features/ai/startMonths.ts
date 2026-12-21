export type StartMonth = {
  year: number
  month: number
  label: string
  available: boolean
  indicative: boolean
  offset: number
}

const CURRENT_FORMAT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Indian/Antananarivo',
  year: 'numeric',
  month: 'numeric',
})
const MONTH_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

/** Même mois civil que l'API : le jour courant à Madagascar. */
export function currentStartMonth(now = new Date()): { year: number; month: number } {
  const parts = CURRENT_FORMAT.formatToParts(now)
  return {
    year: Number(parts.find((part) => part.type === 'year')?.value),
    month: Number(parts.find((part) => part.type === 'month')?.value),
  }
}

export function startMonthOffset(year: number, month: number, now = new Date()): number {
  const current = currentStartMonth(now)
  return (year - current.year) * 12 + month - current.month
}

export function startMonths(now = new Date()): StartMonth[] {
  const current = currentStartMonth(now)
  return Array.from({ length: 4 }, (_, index) => current.year + index).flatMap((year) =>
    Array.from({ length: 12 }, (_, index) => {
      const month = index + 1
      const offset = (year - current.year) * 12 + month - current.month
      return {
        year,
        month,
        label: MONTH_FORMAT.format(new Date(Date.UTC(year, index, 1))),
        available: offset >= 0 && offset <= 36,
        indicative: offset > 24 && offset <= 36,
        offset,
      }
    }),
  )
}

export function firstStartMonth(): StartMonth {
  const first = startMonths().find((option) => option.offset === 0)
  if (!first) throw new Error('Aucun mois de démarrage disponible.')
  return first
}

export function isAllowedStartMonth(year: string, month: string): boolean {
  const offset = startMonthOffset(Number(year), Number(month))
  return offset >= 0 && offset <= 36
}

export function startMonthError(): string {
  const first = firstStartMonth()
  const last = startMonths().find((option) => option.offset === 36)
  return `Choisissez un démarrage entre ${first.label} et ${last?.label ?? ''} (36 mois au maximum).`
}
