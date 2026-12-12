import { ArrowRight, Calculator, ClipboardList, FileText, HardHat } from 'lucide-react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/ui/Settings'
import { useAuth } from '@/lib/auth'

import { ClientDashboard } from './ClientDashboard'

interface Tile {
  icon: typeof Calculator
  title: string
  text: string
  to: string
  permission: string
}

const ENGINEER_TILES: Tile[] = [
  {
    icon: ClipboardList,
    title: 'Demandes attribuées',
    text: 'Études techniques à réaliser.',
    to: '/demandes',
    permission: 'demands.read_assigned',
  },
  {
    icon: FileText,
    title: 'Devis',
    text: 'Devis en préparation et envoyés.',
    to: '/devis',
    permission: 'quotes.manage_assigned',
  },
  {
    icon: HardHat,
    title: 'Projets',
    text: 'Planning, étapes et tâches des chantiers.',
    to: '/projets',
    permission: 'projects.read_assigned',
  },
  {
    icon: Calculator,
    title: 'Simulation',
    text: 'Estimation rapide pour un client.',
    to: '/simulation',
    permission: 'simulations.run',
  },
]

/** Espace d'accueil : tableau de bord du client, accès aux modules pour l'ingénieur. */
export function SpacePage() {
  const { user, can } = useAuth()
  if (!user) return null
  const client = user.role_kind === 'CLIENT'
  const tiles = ENGINEER_TILES.filter((t) => can(t.permission))
  const notice = !user.mfa_enabled ? (
    <Link
      to="/compte/securite"
      className="rounded-card border-separator bg-accent-soft text-body text-accent-hover border p-4 hover:underline"
    >
      Protégez votre compte : activez la double authentification.
    </Link>
  ) : null
  return (
    <div className="atelier-dashboard flex flex-col gap-8">
      {client ? null : (
        <>
          <PageHeader
            eyebrow="Bureau d’études"
            title={`Bonjour, ${user.first_name}`}
            description="Votre activité d’ingénieur."
          />
          {notice}
        </>
      )}
      {client ? (
        <ClientDashboard firstName={user.first_name} notice={notice} />
      ) : (
        <ul className="office-index">
          {tiles.map(({ icon: Icon, title, text, to }) => (
            <li key={title}>
              <Link to={to} className="office-link">
                <div className="flex items-center justify-between">
                  <Icon
                    className="text-accent bg-accent-soft rounded-control mb-3 size-11 p-2.5"
                    aria-hidden="true"
                  />
                  <ArrowRight className="text-label-3 group-hover:text-accent size-5" aria-hidden="true" />
                </div>
                <h2 className="text-headline font-semibold">{title}</h2>
                <p className="text-body text-label-2">{text}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
