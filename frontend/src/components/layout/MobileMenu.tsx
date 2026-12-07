import { X } from 'lucide-react'
import { NavLink } from 'react-router'

import { cn } from '@/lib/cn'
import { useEnter } from '@/lib/motion'

import { useNavigation } from './navigation'

/** Menu en verre (mobile et tablette), déplié depuis la capsule. Le reste de la page est rendu inerte par AppShell, qui gère aussi Échap. */
export function MobileMenu({ onClose }: { onClose: () => void }) {
  const entries = useNavigation()
  const ref = useEnter<HTMLDivElement>(undefined, { y: -8, duration: 0.25 })
  return (
    <div className="fixed inset-0 z-50 px-3 pt-3 sm:pt-5 lg:hidden">
      <div aria-hidden="true" onPointerDown={onClose} className="absolute inset-0 bg-black/20" />
      <div
        ref={ref}
        id="menu-mobile"
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        className="glass glass-strong relative mx-auto max-h-[calc(100dvh-1.5rem)] max-w-5xl overflow-y-auto overscroll-contain rounded-[1.75rem] p-1.5"
      >
        <button
          type="button"
          // Le focus entre dans la boîte de dialogue à son ouverture.
          ref={(element) => element?.focus()}
          onClick={onClose}
          className="hover:bg-fill ml-auto flex size-11 items-center justify-center rounded-full"
          aria-label="Fermer le menu"
        >
          <X className="size-5" aria-hidden="true" />
        </button>
        <nav aria-label="Menu" className="flex flex-col p-1 pt-0">
          {entries.map((entry) => (
            <div key={entry.items[0]?.to} className={entry.items.length > 1 ? 'mt-3' : undefined}>
              {entry.items.length > 1 ? (
                <p className="text-footnote text-label-2 px-4 pb-1">{entry.label}</p>
              ) : null}
              <ul>
                {entry.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onClose}
                      className={({ isActive }) =>
                        cn(
                          'text-body block rounded-2xl px-4 py-3 font-medium',
                          isActive ? 'bg-fill text-label font-semibold' : 'hover:bg-fill',
                        )
                      }
                    >
                      {item.label}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>
      </div>
    </div>
  )
}
