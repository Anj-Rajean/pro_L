import { Menu } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'

import { CloseDot } from '@/components/ui/CloseButton'
import { SwapIcon } from '@/components/ui/SwapIcon'
import { cn } from '@/lib/cn'
import { homePathFor, useAuth } from '@/lib/auth'
import { useEnter } from '@/lib/motion'

import { Brand } from './Brand'
import { GlassHeader, NavPill } from './GlassHeader'
import { navItemClass } from './navItem'

const LINKS = [
  { to: '/#modeles', id: 'modeles', label: 'Maisons' },
  { to: '/#fonctionnalites', id: 'fonctionnalites', label: 'Fonctionnalités' },
  { to: '/#parcours', id: 'parcours', label: 'Comment ça marche' },
  { to: '/simulation', id: 'simulation', label: 'Simulation' },
  { to: '/#a-propos', id: 'a-propos', label: 'À propos' },
]
const actionClass =
  'bg-emphasis text-on-emphasis hover:bg-emphasis-hover inline-flex text-sm min-h-11 items-center gap-1.5 rounded-lg px-4 font-semibold whitespace-nowrap transition-colors lg:min-h-9'
const panelItem = 'text-body hover:bg-fill block rounded-lg px-4 py-3 font-medium'

function Panel({ active, onClose }: { active: string | null; onClose: () => void }) {
  const { user } = useAuth()
  const ref = useEnter<HTMLUListElement>(undefined, { y: -8, duration: 0.25 })
  return (
    <ul
      ref={ref}
      id="menu-public"
      className="bg-surface border-separator shadow-raised absolute inset-x-0 top-full border-b p-2 lg:hidden"
    >
      {LINKS.map((link) => (
        <li key={link.id}>
          <Link
            to={link.to}
            onClick={onClose}
            aria-current={active === link.id ? 'location' : undefined}
            className={cn(panelItem, active === link.id && 'nav-current bg-fill text-label font-semibold')}
          >
            {link.label}
          </Link>
        </li>
      ))}
      {user ? null : (
        <li>
          <Link to="/connexion" onClick={onClose} className={cn(panelItem, 'sm:hidden')}>
            Connexion
          </Link>
        </li>
      )}
    </ul>
  )
}

/** Menu des pages publiques et de connexion. `section` : partie visible de l'accueil. */
export function PublicHeader({ section }: { section?: string | null }) {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const active = section ?? (pathname === '/simulation' ? 'simulation' : null)
  return (
    <GlassHeader wide>
      <Brand className="ml-2 shrink-0" small />
      <nav aria-label="Navigation principale" className="mx-auto hidden lg:block">
        <ul className="relative flex items-center">
          <NavPill active={active} />
          {LINKS.map((link) => (
            <li key={link.id}>
              <Link
                to={link.to}
                data-nav={link.id}
                aria-current={active === link.id ? 'location' : undefined}
                className={navItemClass(active === link.id)}
              >
                {link.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <div className="ml-auto flex items-center gap-1 lg:ml-0">
        {user ? (
          <Link to={homePathFor(user)} className={actionClass}>
            Mon espace
          </Link>
        ) : (
          <>
            {pathname === '/connexion' ? null : (
              <Link to="/connexion" className={cn(navItemClass(false), 'min-h-11 max-sm:hidden lg:min-h-9')}>
                Connexion
              </Link>
            )}
            <Link to="/inscription" className={actionClass}>
              Commencer
            </Link>
          </>
        )}
      </div>
      <button
        type="button"
        className="text-label hover:bg-fill group flex size-11 items-center justify-center rounded-lg lg:hidden"
        aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'}
        aria-expanded={open}
        aria-controls={open ? 'menu-public' : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <SwapIcon on={open} from={<Menu className="size-5" />} to={<CloseDot />} />
      </button>
      {open ? <Panel active={active} onClose={() => setOpen(false)} /> : null}
    </GlassHeader>
  )
}
