import { ChevronDown } from 'lucide-react'
import { useRef } from 'react'
import { NavLink, useLocation } from 'react-router'

import { cn } from '@/lib/cn'

import { NavPill } from './GlassHeader'
import { isActive, useNavigation, type NavEntry, type NavItem } from './navigation'
import { navItemClass } from './navItem'

function Flyout({ id, entry, onClose }: { id: string; entry: NavEntry; onClose: () => void }) {
  return (
    // La marge haute fait partie du panneau : la souris le rejoint sans quitter le menu.
    <div id={id} className="absolute top-full left-1/2 -translate-x-1/2 pt-3.5">
      <ul className="bg-surface border-separator shadow-raised min-w-60 rounded-xl border p-2">
        {entry.items.map((item) => (
          <li key={item.to}>
            <NavLink
              to={item.to}
              end={item.end}
              onClick={onClose}
              className={({ isActive: active }) =>
                cn(
                  'text-body block rounded-2xl px-4 py-2.5 font-medium whitespace-nowrap',
                  active ? 'nav-current bg-fill text-label font-semibold' : 'hover:bg-fill',
                )
              }
            >
              {item.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Entrées de la capsule. Une rubrique ouvre un panneau en verre au survol (souris), au clic ou
 * au clavier ; la pastille glisse sous la page active.
 */
export function TopNav({
  open,
  onOpenChange,
}: {
  open: string | null
  onOpenChange: (label: string | null) => void
}) {
  const entries = useNavigation()
  const { pathname } = useLocation()
  // Ouvert par survol : le clic qui suit ne doit pas refermer le panneau aussitôt.
  const hovered = useRef<string | null>(null)

  const current = entries.find((entry) => entry.items.some((item) => isActive(item, pathname)))

  const link = (item: NavItem) => (
    <NavLink
      to={item.to}
      end={item.end}
      onPointerEnter={() => onOpenChange(null)}
      onClick={() => onOpenChange(null)}
      data-nav={item.label}
      className={({ isActive: active }) => navItemClass(active)}
    >
      {item.label}
    </NavLink>
  )

  return (
    <nav aria-label="Navigation principale" className="mx-auto hidden lg:block">
      <ul className="relative flex items-center">
        <NavPill active={current?.label ?? null} />
        {entries.map((entry) => {
          const [first] = entry.items
          if (first && entry.items.length === 1) return <li key={first.to}>{link(first)}</li>
          const expanded = open === entry.label
          const id = `panneau-${entry.label.toLowerCase()}`
          return (
            <li key={entry.label} className="relative">
              <button
                type="button"
                data-flyout={entry.label}
                aria-expanded={expanded}
                aria-controls={expanded ? id : undefined}
                onPointerEnter={(event) => {
                  if (event.pointerType === 'touch') return
                  hovered.current = entry.label
                  onOpenChange(entry.label)
                }}
                onPointerLeave={() => {
                  hovered.current = null
                }}
                onClick={() => onOpenChange(expanded && hovered.current !== entry.label ? null : entry.label)}
                data-nav={entry.label}
                className={navItemClass(expanded || entry === current)}
              >
                {entry.label}
                <ChevronDown
                  className={cn('size-3.5 transition-transform', expanded && 'rotate-180')}
                  aria-hidden="true"
                />
              </button>
              {expanded ? <Flyout id={id} entry={entry} onClose={() => onOpenChange(null)} /> : null}
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
