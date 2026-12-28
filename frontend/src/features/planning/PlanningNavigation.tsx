import { Link, useNavigate } from 'react-router'
import { SelectControl } from '@/components/ui/Select'
import type { TabItem } from '@/components/ui/TabNav'
import { cn } from '@/lib/cn'

export type ViewGroup = 'Tâches' | 'Dates' | 'Analyse'

/** Les deux présentations utilisent les mêmes liens pour conserver les filtres et l’historique. */
export function PlanningNavigation({ items }: { items: (TabItem & { group: ViewGroup })[] }) {
  const navigate = useNavigate()
  const groups = (['Tâches', 'Dates', 'Analyse'] as const).map((label) => ({
    label,
    links: items.filter((i) => i.group === label),
  }))
  const active = items.find((i) => i.active)
  return (
    <nav aria-label="Vues du planning" className="@container print:hidden">
      <div className="relative @min-[54rem]:hidden">
        <SelectControl
          aria-label="Vue du planning"
          value={active?.to}
          onChange={(e) => void navigate(e.target.value, { preventScrollReset: true })}
        >
          {groups.map((g) => (
            <optgroup key={g.label} label={g.label}>
              {g.links.map((item) => (
                <option key={item.to} value={item.to}>
                  {item.label}
                </option>
              ))}
            </optgroup>
          ))}
        </SelectControl>
      </div>
      <div className="divide-separator hidden items-center @min-[54rem]:flex @min-[54rem]:divide-x">
        {groups.map((g) => (
          <div key={g.label} role="group" aria-label={g.label} className="px-3 first:pl-0 last:pr-0">
            <div className="flex gap-1">
              {g.links.map(({ label, active, to }) => (
                <Link
                  key={label}
                  to={to}
                  preventScrollReset
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'text-footnote inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 font-medium whitespace-nowrap transition-colors',
                    active
                      ? 'bg-fill text-label font-semibold'
                      : 'text-label-2 hover:bg-fill hover:text-label',
                  )}
                >
                  {label}
                </Link>
              ))}
            </div>
          </div>
        ))}
      </div>
    </nav>
  )
}
