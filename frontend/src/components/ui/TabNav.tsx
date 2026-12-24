import type { LucideIcon } from 'lucide-react'
import { Link } from 'react-router'

import { cn } from '@/lib/cn'

export interface TabItem {
  to: string
  label: string
  active: boolean
  icon?: LucideIcon
  count?: number
}

/** Sur petit écran, amène l'onglet actif dans la partie visible de la barre. */
function showTab(link: HTMLAnchorElement | null) {
  const bar = link?.closest('nav')
  if (!link || !bar) return
  const left = link.offsetLeft - bar.scrollLeft
  if (left < 0 || left + link.offsetWidth > bar.clientWidth) {
    bar.scrollLeft = link.offsetLeft - (bar.clientWidth - link.offsetWidth) / 2
  }
}

/** Navigation secondaire : des liens, pour que chaque vue ait son adresse. */
export function TabNav({
  label,
  items,
  variant = 'underline',
}: {
  label: string
  items: TabItem[]
  variant?: 'underline' | 'segmented'
}) {
  const segmented = variant === 'segmented'
  return (
    <nav
      aria-label={label}
      className="relative min-w-0 flex-1 [scrollbar-width:thin] overflow-x-auto overscroll-x-contain print:hidden"
    >
      <ul
        className={cn(
          'flex w-max gap-1',
          segmented ? 'bg-fill rounded-full p-1' : 'border-separator min-w-full border-b',
        )}
      >
        {items.map((item) => (
          <li key={item.label}>
            <Link
              to={item.to}
              preventScrollReset
              aria-current={item.active ? 'page' : undefined}
              ref={item.active ? showTab : undefined}
              className={cn(
                'flex items-center gap-1.5 px-3 font-medium whitespace-nowrap transition-colors duration-200',
                segmented
                  ? 'text-footnote min-h-9 rounded-full max-md:min-h-11'
                  : 'text-body -mb-px min-h-11 border-b-2',
                item.active
                  ? segmented
                    ? 'bg-surface text-label font-semibold shadow-sm'
                    : 'border-accent text-accent font-semibold'
                  : 'text-label-2 hover:text-label border-transparent',
              )}
            >
              {item.icon && <item.icon className="size-4" aria-hidden="true" />}
              {item.label}
              {item.count ? (
                <span className="bg-fill text-caption text-label-2 rounded-full px-1.5 py-0.5 tabular-nums">
                  {item.count}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
