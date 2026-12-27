import { ChevronDown } from 'lucide-react'
import { Link, useNavigate } from 'react-router'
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
        <label className="border-separator bg-surface flex min-h-11 items-center gap-2 rounded-xl border px-3">
          <span className="text-label-2 text-footnote">Vue</span>
          <select
            aria-label="Vue du planning"
            className="text-body min-w-0 flex-1 appearance-none bg-transparent py-2 font-medium"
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
          </select>
          <ChevronDown className="text-label-2 size-4" aria-hidden="true" />
        </label>
      </div>
      <div className="divide-separator hidden items-center @min-[54rem]:flex @min-[54rem]:divide-x">
        {groups.map((g) => (
          <div key={g.label} role="group" aria-label={g.label} className="px-3 first:pl-0 last:pr-0">
            <p className="text-caption text-label-2 mb-1 px-2.5 font-medium">{g.label}</p>
            <div className="flex gap-1">
              {g.links.map(({ label, icon: Icon, active, to }) => (
                <Link
                  key={label}
                  to={to}
                  preventScrollReset
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'text-footnote inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 font-medium whitespace-nowrap transition-colors',
                    active
                      ? 'bg-accent-soft text-accent-hover font-semibold'
                      : 'text-label-2 hover:bg-fill hover:text-label',
                  )}
                >
                  {Icon && <Icon className="size-4" aria-hidden="true" />}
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
