import { FileText, History, ListChecks, SlidersHorizontal } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { cn } from '@/lib/cn'

const sections = [
  ['Prestations', ListChecks],
  ['Conditions', SlidersHorizontal],
  ['Documents', FileText],
  ['Historique', History],
] as const

export type QuoteSection = (typeof sections)[number][0]

export function QuoteSections({
  active,
  onSelect,
}: {
  active: QuoteSection | null
  onSelect: (value: QuoteSection) => void
}) {
  return (
    <nav aria-label="Rubriques du devis" className="grid grid-cols-2 gap-1 sm:flex sm:flex-wrap">
      {sections.map(([label, Icon]) => (
        <Button
          key={label}
          size="sm"
          variant="plain"
          icon={<Icon className="size-4" aria-hidden="true" />}
          aria-pressed={active === label}
          onClick={() => onSelect(label)}
          className={cn(
            'justify-start! rounded-lg!',
            active === label ? 'bg-accent-soft text-accent-hover' : 'text-label-2 hover:bg-fill',
            label === 'Documents' && 'sm:ml-3',
          )}
        >
          {label}
        </Button>
      ))}
    </nav>
  )
}
