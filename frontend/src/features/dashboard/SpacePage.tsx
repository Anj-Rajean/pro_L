import { ShieldCheck } from 'lucide-react'
import { Link } from 'react-router'

import { PageHeader } from '@/components/ui/Settings'
import { useAuth } from '@/lib/auth'
import { useProfile } from '@/features/account/queries'

import { ClientDashboard } from './ClientDashboard'
import { EngineerDashboard } from './EngineerDashboard'

/** Espace d'accueil : ce qui attend la personne, puis où en sont ses projets. */
export function SpacePage() {
  const { user } = useAuth()
  const profile = useProfile()
  if (!user) return null
  const client = user.role_kind === 'CLIENT'
  const notice = !user.mfa_enabled ? (
    <Link
      to="/compte/securite"
      className="text-footnote text-label-2 hover:text-accent-hover inline-flex items-center gap-2 self-start py-2 hover:underline"
    >
      <ShieldCheck aria-hidden className="size-4 shrink-0" />
      Protégez votre compte avec la double authentification.
    </Link>
  ) : null
  const verification = profile.data?.engineer_profile?.verification_status
  return (
    <div
      data-page-title="Mon espace"
      className="atelier-dashboard mx-auto flex w-full max-w-4xl min-w-0 flex-col gap-12 pb-10"
    >
      {client ? null : <PageHeader title={`Bonjour, ${user.first_name}`} />}
      {client ? (
        <ClientDashboard firstName={user.first_name} notice={notice} />
      ) : verification !== 'verified' ? (
        <div>
          <h2 className="text-title3 font-semibold tracking-tight">
            {verification === 'rejected'
              ? 'Votre dossier a été refusé'
              : verification === 'suspended'
                ? 'Votre vérification est suspendue'
                : 'Nous vérifions votre profil'}
          </h2>
          {verification === 'rejected' ? (
            <p className="mt-2">{profile.data?.engineer_profile?.verification_reason}</p>
          ) : null}
          <p className="text-label-2 mt-2">
            Les missions, devis et projets s’ouvriront dès que votre profil sera validé.
          </p>
          <Link className="text-accent mt-4 inline-block font-semibold" to="/compte/profil-professionnel">
            Voir mon profil professionnel
          </Link>
        </div>
      ) : (
        <EngineerDashboard />
      )}
      {client ? null : notice}
    </div>
  )
}
