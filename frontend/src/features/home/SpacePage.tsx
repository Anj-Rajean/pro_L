import { ArrowRight, Calculator, ClipboardList, FileText, HardHat } from 'lucide-react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/ui/Settings'
import { useAuth } from '@/lib/auth'

interface Tile {
  icon: typeof Calculator
  title: string
  text: string
  to: string
  permission: string
}

const CLIENT_TILES: Tile[] = [
  {
    icon: Calculator,
    title: 'Simulation',
    text: 'Estimez le coût de votre future maison.',
    to: '/simulation',
    permission: 'simulations.run',
  },
  {
    icon: ClipboardList,
    title: 'Mes demandes',
    text: 'Suivez vos demandes de construction.',
    to: '/demandes',
    permission: 'demands.read_own',
  },
  {
    icon: FileText,
    title: 'Mes devis',
    text: 'Acceptez, refusez ou demandez une révision.',
    to: '/devis',
    permission: 'quotes.read_own',
  },
  {
    icon: HardHat,
    title: 'Mon chantier',
    text: 'Planning, avancement et photos des travaux.',
    to: '/projets',
    permission: 'projects.read_own',
  },
]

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

/** Espace d'accueil client / ingénieur : accès aux modules selon les permissions. */
export function SpacePage() {
  const { user, can } = useAuth()
  if (!user) return null
  const engineer = user.role_kind === 'ENGINEER'
  const tiles = (engineer ? ENGINEER_TILES : CLIENT_TILES).filter((t) => can(t.permission))
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Bonjour ${user.first_name}`}
        description={engineer ? 'Votre activité d’ingénieur.' : 'Votre projet de construction.'}
      />
      {!user.mfa_enabled ? (
        <Link
          to="/compte/securite"
          className="rounded-card border-separator bg-accent-soft text-body text-accent-hover border p-4 hover:underline"
        >
          Protégez votre compte : activez la double authentification.
        </Link>
      ) : null}
      <ul className="grid gap-4 sm:grid-cols-2">
        {tiles.map(({ icon: Icon, title, text, to }) => (
          <li key={title}>
            <Link
              to={to}
              className="rounded-card border-separator bg-surface shadow-card hover:border-accent/50 flex h-full flex-col gap-3 border p-6 transition-colors"
            >
              <div className="flex items-center justify-between">
                <Icon className="text-accent size-6" aria-hidden="true" />
                <ArrowRight className="text-label-3 size-5" aria-hidden="true" />
              </div>
              <h2 className="text-headline font-semibold">{title}</h2>
              <p className="text-body text-label-2">{text}</p>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
