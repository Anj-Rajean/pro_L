import { Menu } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'

import { CloseDot } from '@/components/ui/CloseButton'
import { homePathFor, useAuth } from '@/lib/auth'
import { useEnter } from '@/lib/motion'

import { Brand } from './Brand'
import { GlassHeader, NavPill } from './GlassHeader'
import { navItemClass } from './navItem'

const LINKS = [
  { to: '/#accueil', id: 'accueil', label: 'Accueil' },
  { to: '/#fonctionnalites', id: 'fonctionnalites', label: 'Fonctionnalités' },
  { to: '/simulation', id: 'simulation', label: 'Simulation' },
]
const panelItem = 'text-body hover:bg-fill block rounded-2xl px-4 py-3 font-medium'

function Panel({ active, onClose }: { active: string | null; onClose: () => void }) {
  const { user } = useAuth()
  const ref = useEnter<HTMLUListElement>(undefined, { y: -8, duration: 0.25 })
  return (
    <ul
      ref={ref}
      id="menu-public"
      className="glass glass-strong absolute inset-x-0 top-full mt-2 rounded-[1.5rem] p-2 md:hidden"
    >
      {LINKS.map((link) => (
        <li key={link.id}>
          <Link
            to={link.to}
            onClick={onClose}
            aria-current={active === link.id ? 'location' : undefined}
            className={panelItem}
          >
            {link.label}
          </Link>
        </li>
      ))}
      {user ? null : (
        <li>
          <Link to="/inscription" onClick={onClose} className={panelItem}>
            Créer un compte
          </Link>
        </li>
      )}
    </ul>
  )
}

/** Menu des pages publiques et de connexion. `section` : partie visible de l'accueil. */
export function PublicHeader({ section }: { section?: string }) {
  const { user } = useAuth()
  const { pathname } = useLocation()
  const [open, setOpen] = useState(false)
  const active = section ?? (pathname === '/simulation' ? 'simulation' : null)
  const account = user
    ? { to: homePathFor(user), label: 'Mon espace' }
    : pathname === '/connexion'
      ? { to: '/inscription', label: 'Inscription' }
      : { to: '/connexion', label: 'Connexion' }
  return (
    <GlassHeader>
      <Brand className="shrink-0" compact />
      <nav aria-label="Navigation principale" className="mx-auto hidden md:block">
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
      <Link
        to={account.to}
        className="bg-accent text-on-accent hover:bg-accent-hover text-footnote ml-auto inline-flex min-h-11 items-center rounded-full px-4 font-semibold transition-colors md:ml-0 md:min-h-9"
      >
        {account.label}
      </Link>
      <button
        type="button"
        className="text-label hover:bg-fill group flex size-11 items-center justify-center rounded-full md:hidden"
        aria-label={open ? 'Fermer le menu' : 'Ouvrir le menu'}
        aria-expanded={open}
        aria-controls={open ? 'menu-public' : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        {open ? <CloseDot /> : <Menu className="size-5" aria-hidden="true" />}
      </button>
      {open ? <Panel active={active} onClose={() => setOpen(false)} /> : null}
    </GlassHeader>
  )
}
