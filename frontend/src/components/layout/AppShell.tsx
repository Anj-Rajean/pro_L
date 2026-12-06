import {
  BarChart3,
  Brain,
  Calculator,
  ClipboardList,
  FileText,
  HardHat,
  Home,
  LayoutGrid,
  Mail,
  Menu,
  Package,
  ScrollText,
  Shield,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'

import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'

import { Brand } from './Brand'
import { ProfileMenu } from './ProfileMenu'

interface NavItem {
  to: string
  label: string
  icon: ReactNode
  permission?: string
  end?: boolean
}

const icon = (Icon: typeof Home) => <Icon className="size-4.5" aria-hidden="true" />

const workNav: NavItem[] = [
  { to: '/simulations', label: 'Mes simulations', icon: icon(Calculator), permission: 'demands.create' },
  { to: '/demandes', label: 'Demandes', icon: icon(ClipboardList), permission: 'demands.read_own' },
  {
    to: '/demandes',
    label: 'Demandes attribuées',
    icon: icon(ClipboardList),
    permission: 'demands.read_assigned',
  },
  { to: '/devis', label: 'Devis', icon: icon(FileText), permission: 'quotes.read_own' },
  { to: '/devis', label: 'Devis', icon: icon(FileText), permission: 'quotes.manage_assigned' },
  { to: '/projets', label: 'Projets', icon: icon(HardHat), permission: 'projects.read_own' },
  { to: '/projets', label: 'Projets', icon: icon(HardHat), permission: 'projects.read_assigned' },
]

const adminNav: NavItem[] = [
  { to: '/admin', label: 'Tableau de bord', icon: icon(BarChart3), permission: 'stats.read', end: true },
  { to: '/demandes', label: 'Demandes', icon: icon(ClipboardList), permission: 'projects.read_all' },
  { to: '/projets', label: 'Projets', icon: icon(HardHat), permission: 'projects.read_all' },
  { to: '/admin/utilisateurs', label: 'Utilisateurs', icon: icon(Users), permission: 'users.read' },
  { to: '/admin/invitations', label: 'Invitations', icon: icon(Mail), permission: 'users.create' },
  { to: '/admin/roles', label: 'Rôles', icon: icon(Shield), permission: 'roles.read' },
  {
    to: '/admin/permissions',
    label: 'Matrice des permissions',
    icon: icon(LayoutGrid),
    permission: 'roles.read',
  },
  { to: '/admin/audit', label: 'Journal d’audit', icon: icon(ScrollText), permission: 'audit.read' },
  {
    to: '/admin/estimation',
    label: 'Estimation et prédiction',
    icon: icon(Brain),
    permission: 'catalog.manage',
  },
  { to: '/admin/prestations', label: 'Prestations', icon: icon(Package), permission: 'catalog.manage' },
  {
    to: '/admin/politique',
    label: 'Politique de sécurité',
    icon: icon(SlidersHorizontal),
    permission: 'policy.manage',
  },
]

function NavGroup({
  title,
  items,
  onNavigate,
}: {
  title: string
  items: NavItem[]
  onNavigate?: () => void
}) {
  const { can } = useAuth()
  const visible = items
    .filter((item) => !item.permission || can(item.permission))
    .filter((item, index, all) => all.findIndex((other) => other.to === item.to) === index)
  if (visible.length === 0) return null
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-caption text-label-3 px-3 pb-1 font-semibold tracking-wide uppercase">{title}</p>
      {visible.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'rounded-control text-body flex items-center gap-3 px-3 py-2 transition-colors',
              isActive
                ? 'bg-accent-soft text-accent font-semibold'
                : 'text-label-2 hover:bg-fill hover:text-label',
            )
          }
        >
          {item.icon}
          {item.label}
        </NavLink>
      ))}
    </div>
  )
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { user } = useAuth()
  if (!user) return null
  const space: NavItem[] =
    user.role_kind === 'ADMIN' ? [] : [{ to: '/espace', label: 'Mon espace', icon: icon(Home), end: true }]
  return (
    <div className="flex h-full flex-col gap-6 p-4">
      <Brand to={user.role_kind === 'ADMIN' ? '/admin' : '/espace'} className="px-2" />
      <nav aria-label="Navigation principale" className="flex flex-1 flex-col gap-6 overflow-y-auto">
        {space.length ? (
          <NavGroup title="Espace" items={[...space, ...workNav]} onNavigate={onNavigate} />
        ) : null}
        <NavGroup title="Administration" items={adminNav} onNavigate={onNavigate} />
      </nav>
    </div>
  )
}

export function AppShell() {
  const location = useLocation()
  // Le menu mobile est lié à la page où il a été ouvert : il se ferme dès que l'on navigue.
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === location.pathname
  const setOpen = (value: boolean) => setOpenAt(value ? location.pathname : null)
  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[17rem_1fr]">
      <a
        href="#contenu"
        className="focus:bg-surface sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:p-2"
      >
        Aller au contenu
      </a>
      <aside className="border-separator bg-surface-2 sticky top-0 hidden h-dvh border-r lg:block">
        <Sidebar />
      </aside>
      <div className="flex min-w-0 flex-col">
        {/* Barre supérieure en verre : menu (mobile) et menu du profil. */}
        <header className="sticky top-0 z-30 px-3 pt-3 lg:pointer-events-none lg:px-6 [&>*]:pointer-events-auto">
          <div className="glass flex items-center justify-between gap-3 rounded-full py-1.5 pr-1.5 pl-2 lg:ml-auto lg:w-fit lg:pl-1.5">
            <div className="flex items-center gap-1 lg:hidden">
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="hover:bg-fill rounded-full p-2"
                aria-label="Ouvrir le menu"
                aria-expanded={open}
                aria-controls="menu-mobile"
              >
                <Menu className="size-5" aria-hidden="true" />
              </button>
              <Brand compact />
            </div>
            <ProfileMenu />
          </div>
        </header>
        {open ? (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button
              type="button"
              className="animate-fade-in absolute inset-0 bg-black/40"
              aria-label="Fermer le menu"
              onClick={() => setOpen(false)}
            />
            <div
              id="menu-mobile"
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
              className="animate-sheet-in bg-surface shadow-overlay absolute inset-y-0 left-0 w-80 max-w-[85vw]"
            >
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="hover:bg-fill absolute top-4 right-4 rounded-full p-2"
                aria-label="Fermer le menu"
              >
                <X className="size-5" aria-hidden="true" />
              </button>
              <Sidebar onNavigate={() => setOpen(false)} />
            </div>
          </div>
        ) : null}
        <main id="contenu" className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
