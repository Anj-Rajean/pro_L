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
  quiet = false,
}: {
  label: string
  items: TabItem[]
  /** Second niveau : du texte seul, pour ne pas empiler deux barres soulignées. */
  quiet?: boolean
}) {
  return (
    <nav
      aria-label={label}
      className="relative min-w-0 flex-1 [scrollbar-width:thin] overflow-x-auto overscroll-x-contain print:hidden"
    >
      <ul className={cn('flex w-max min-w-full', quiet ? 'gap-5' : 'border-separator gap-1 border-b')}>
        {items.map((item) => (
          <li key={item.label}>
            <Link
              to={item.to}
              preventScrollReset
              aria-current={item.active ? 'page' : undefined}
              ref={item.active ? showTab : undefined}
              className={cn(
                'flex min-h-11 items-center gap-1.5 font-medium whitespace-nowrap transition-colors duration-200',
                quiet ? 'text-footnote' : 'text-body -mb-px border-b-2 px-3',
                item.active ? 'text-label font-semibold' : 'text-label-2 hover:text-label',
                !quiet && (item.active ? 'border-label' : 'border-transparent'),
              )}
            >
              {item.icon && <item.icon className="size-4" aria-hidden="true" />}
              {item.label}
              {item.count ? (
                <span className="text-caption text-label-2 tabular-nums">{item.count}</span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  )
}
