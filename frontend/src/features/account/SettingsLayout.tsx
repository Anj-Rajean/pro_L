import {
  Activity,
  Bell,
  ChevronLeft,
  Database,
  Palette,
  Scale,
  ShieldCheck,
  Smartphone,
  UserRound,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'

import { useAuth } from '@/lib/auth'
import { cn } from '@/lib/cn'

interface Section {
  to: string
  label: string
  icon: ReactNode
}

const ic = 'size-4.5'

function useSettingsSections(): Section[] {
  const { user } = useAuth()
  return [
    { to: '/compte/informations', label: 'Profil', icon: <UserRound className={ic} aria-hidden="true" /> },
    ...(user?.role_kind === 'ENGINEER'
      ? [
          {
            to: '/compte/profil-professionnel',
            label: 'Profil professionnel',
            icon: <Activity className={ic} aria-hidden="true" />,
          },
        ]
      : []),
    { to: '/compte/apparence', label: 'Apparence', icon: <Palette className={ic} aria-hidden="true" /> },
    { to: '/compte/notifications', label: 'Notifications', icon: <Bell className={ic} aria-hidden="true" /> },
    { to: '/compte/securite', label: 'Sécurité', icon: <ShieldCheck className={ic} aria-hidden="true" /> },
    {
      to: '/compte/appareils',
      label: 'Sessions actives',
      icon: <Smartphone className={ic} aria-hidden="true" />,
    },
    {
      to: '/compte/donnees',
      label: 'Données et confidentialité',
      icon: <Database className={ic} aria-hidden="true" />,
    },
    {
      to: '/compte/informations-legales',
      label: 'Informations légales',
      icon: <Scale className={ic} aria-hidden="true" />,
    },
  ]
}

function SettingsNav({ sections, className }: { sections: Section[]; className: string }) {
  return (
    <nav aria-label="Paramètres" className={className}>
      <p className="text-caption text-label-2 hidden px-3 pb-2 font-semibold tracking-wide uppercase lg:block">
        Paramètres
      </p>
      <ul className="rounded-card border-separator bg-surface flex flex-col overflow-hidden border lg:sticky lg:top-28 lg:gap-0.5 lg:overflow-visible lg:border-0 lg:bg-transparent">
        {sections.map((section) => (
          <li key={section.to} className="border-separator border-b last:border-0 lg:border-0">
            <NavLink
              to={section.to}
              className={({ isActive }) =>
                cn(
                  'text-body lg:rounded-control flex items-center gap-3 px-4 py-3 transition-colors lg:px-3 lg:py-2',
                  isActive
                    ? 'bg-accent-soft text-accent-hover font-semibold'
                    : 'text-label-2 hover:bg-fill hover:text-label',
                )
              }
            >
              {section.icon}
              {section.label}
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}

/**
 * Écran des paramètres : navigation verticale compacte à gauche, section à droite.
 * Sur mobile : la liste des sections (page /compte), puis chaque section en plein écran.
 */
export function SettingsLayout() {
  const sections = useSettingsSections()
  const { pathname } = useLocation()
  const atIndex = pathname === '/compte' || pathname === '/compte/'
  return (
    <div className="lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10">
      {/* Sur mobile, la liste suit le titre de la page /compte ; elle est absente des sections. */}
      <SettingsNav sections={sections} className="hidden lg:block" />
      <div className="min-w-0">
        {atIndex ? null : (
          <Link
            to="/compte"
            className="text-accent text-body mb-2 inline-flex min-h-11 items-center gap-1 font-medium lg:hidden"
          >
            <ChevronLeft className="size-4.5" aria-hidden="true" />
            Paramètres
          </Link>
        )}
        <Outlet />
        {atIndex ? <SettingsNav sections={sections} className="mt-8 lg:hidden" /> : null}
      </div>
    </div>
  )
}
