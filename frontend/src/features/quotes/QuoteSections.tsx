import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'

const sections = ['Prestations', 'Conditions', 'Documents', 'Historique'] as const

export type QuoteSection = (typeof sections)[number]

export function QuoteSections({
  active,
  onSelect,
}: {
  active: QuoteSection | null
  onSelect: (value: QuoteSection) => void
}) {
  return (
    <nav aria-label="Rubriques du devis" className="-mx-3 flex flex-wrap">
      {sections.map((label) => (
        <Button
          key={label}
          size="sm"
          variant="plain"
          aria-pressed={active === label}
          onClick={() => onSelect(label)}
          className={cn(active === label ? 'text-label!' : 'text-label-3! hover:text-label!')}
        >
          {label}
        </Button>
      ))}
    </nav>
  )
}
