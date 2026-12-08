import { Link } from 'react-router'

import { cn } from '@/lib/cn'

export interface TabItem {
  to: string
  label: string
  active: boolean
  count?: number
}

/** Sur petit écran, amène l'onglet actif dans la partie visible de la barre. */
function showTab(link: HTMLAnchorElement | null) {
  const bar = link?.closest('nav')
  if (link && bar) bar.scrollLeft = link.offsetLeft - (bar.clientWidth - link.offsetWidth) / 2
}

/** Navigation secondaire : des liens, pour que chaque vue ait son adresse. */
export function TabNav({ label, items }: { label: string; items: TabItem[] }) {
  return (
    <nav
      aria-label={label}
      className="relative -mx-4 [scrollbar-width:none] overflow-x-auto px-4 sm:mx-0 sm:px-0 print:hidden"
    >
      <ul className="border-separator flex w-max min-w-full gap-1 border-b">
        {items.map((item) => (
          <li key={item.label}>
            <Link
              to={item.to}
              preventScrollReset
              aria-current={item.active ? 'page' : undefined}
              ref={item.active ? showTab : undefined}
              className={cn(
                'text-body -mb-px flex min-h-11 items-center gap-1.5 border-b-2 px-3 font-medium whitespace-nowrap transition-colors duration-200',
                item.active
                  ? 'border-accent text-accent font-semibold'
                  : 'text-label-2 hover:text-label border-transparent',
              )}
            >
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
