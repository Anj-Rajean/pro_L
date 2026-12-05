import { Calculator, ClipboardList, FileText, HardHat } from 'lucide-react'
import { Link } from 'react-router'

import { Badge } from '@/components/ui/Badge'
import { PageHeader } from '@/components/ui/Settings'
import { useAuth } from '@/lib/auth'

/** Espace d'accueil client / ingénieur. Les modules métier seront branchés ici. */
export function SpacePage() {
  const { user } = useAuth()
  if (!user) return null
  const engineer = user.role_kind === 'ENGINEER'
  const tiles = engineer
    ? [
        { icon: ClipboardList, title: 'Demandes attribuées', text: 'Études techniques à réaliser.' },
        { icon: FileText, title: 'Devis', text: 'Devis en préparation et envoyés.' },
        { icon: HardHat, title: 'Projets', text: 'Planning, étapes et tâches des chantiers.' },
      ]
    : [
        { icon: Calculator, title: 'Simulation', text: 'Estimez le coût de votre future maison.' },
        { icon: ClipboardList, title: 'Mes demandes', text: 'Suivez vos demandes de construction.' },
        { icon: FileText, title: 'Mes devis', text: 'Acceptez, refusez ou demandez une révision.' },
      ]
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title={`Bonjour ${user.first_name}`}
        description={engineer ? 'Votre activité d’ingénieur.' : 'Votre projet de construction.'}
      />
      {!user.mfa_enabled ? (
        <Link
          to="/compte/securite"
          className="rounded-card border-separator bg-accent-soft text-body text-accent border p-4 hover:underline"
        >
          Protégez votre compte : activez la double authentification.
        </Link>
      ) : null}
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map(({ icon: Icon, title, text }) => (
          <li
            key={title}
            className="rounded-card border-separator bg-surface shadow-card flex flex-col gap-3 border p-6"
          >
            <div className="flex items-center justify-between">
              <Icon className="text-accent size-6" aria-hidden="true" />
              <Badge>Bientôt</Badge>
            </div>
            <h2 className="text-headline font-semibold">{title}</h2>
            <p className="text-body text-label-2">{text}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}
