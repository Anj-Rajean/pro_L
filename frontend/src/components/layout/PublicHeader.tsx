import { ArrowRight, Menu } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'

import { CloseDot } from '@/components/ui/CloseButton'
import { cn } from '@/lib/cn'
import { homePathFor, useAuth } from '@/lib/auth'
import { useEnter } from '@/lib/motion'

import { Brand } from './Brand'
import { GlassHeader, NavPill } from './GlassHeader'
import { navItemClass } from './navItem'

const LINKS = [
  { to: '/#fonctionnalites', id: 'fonctionnalites', label: 'Fonctionnalités' },
  { to: '/#parcours', id: 'parcours', label: 'Comment ça marche' },
  { to: '/#modeles', id: 'modeles', label: 'Modèles' },
  { to: '/simulation', id: 'simulation', label: 'Simulation' },
  { to: '/#a-propos', id: 'a-propos', label: 'À propos' },
]
const actionClass =
  'group bg-accent text-on-accent hover:bg-accent-hover text-footnote inline-flex min-h-11 items-center gap-1.5 rounded-full px-4 font-semibold whitespace-nowrap transition-colors lg:min-h-9'
const panelItem = 'text-body hover:bg-fill block rounded-2xl px-4 py-3 font-medium'

function Panel({ active, onClose }: { active: string | null; onClose: () => void }) {
  const { user } = useAuth()
  const ref = useEnter<HTMLUListElement>(undefined, { y: -8, duration: 0.25 })
  return (
    <ul
      ref={ref}
      id="menu-public"
      className="glass glass-strong absolute inset-x-0 top-full mt-2 rounded-[1.5rem] p-2 lg:hidden"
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
  const ref = useEnter<HTMLElement>(undefined, { y: -12, duration: 0.4 })
  return (
    <GlassHeader ref={ref} wide strong>
      <Brand className="atelier-brand shrink-0" />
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
              <ArrowRight
                className="size-3.5 transition-transform group-hover:translate-x-[3px]"
                aria-hidden="true"
              />
            </Link>
          </>
        )}
      </div>
      <button
        type="button"
        className="text-label hover:bg-fill group flex size-11 items-center justify-center rounded-full lg:hidden"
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
