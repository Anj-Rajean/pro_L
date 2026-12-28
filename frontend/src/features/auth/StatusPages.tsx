import { Ban, CheckCircle2, Clock, Compass, Lock } from 'lucide-react'
import { Link } from 'react-router'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { buttonClass } from '@/components/ui/Button'
import { homePathFor, useAuth } from '@/lib/auth'

export function SessionExpiredPage() {
  return (
    <AuthLayout
      title="Session expirée"
      subtitle="Par sécurité, vous avez été déconnecté(e). Reconnectez-vous pour continuer."
      icon={
        <StatusIcon tone="warning">
          <Clock className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
    >
      <Link to="/connexion" className={buttonClass('primary', 'lg', 'w-full')}>
        Se reconnecter
      </Link>
    </AuthLayout>
  )
}

export function AccountSuspendedPage() {
  return (
    <AuthLayout
      title="Compte suspendu"
      subtitle="L’accès à ce compte a été suspendu par un administrateur. Contactez le support IOLTY pour en connaître la raison."
      icon={
        <StatusIcon tone="danger">
          <Ban className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
    >
      <Link to="/" className={buttonClass('secondary', 'lg', 'w-full')}>
        Retour à l’accueil
      </Link>
    </AuthLayout>
  )
}

export function AccountDeletedPage() {
  return (
    <AuthLayout
      title="Compte supprimé"
      subtitle="Vos données personnelles ont été effacées et vous avez été déconnecté. Un email de confirmation vous a été envoyé."
      icon={
        <StatusIcon tone="success">
          <CheckCircle2 className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
    >
      <Link to="/" className={buttonClass('secondary', 'lg', 'w-full')}>
        Retour à l’accueil
      </Link>
    </AuthLayout>
  )
}

export function AccessDeniedPage() {
  const { user } = useAuth()
  return (
    <AuthLayout
      title="Accès refusé"
      subtitle="Vous n’avez pas les autorisations nécessaires pour consulter cette page."
      icon={
        <StatusIcon tone="danger">
          <Lock className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
    >
      <Link to={user ? homePathFor(user) : '/'} className={buttonClass('emphasis', 'lg', 'w-full')}>
        Retour à mon espace
      </Link>
    </AuthLayout>
  )
}

export function NotFoundPage() {
  const { user } = useAuth()
  return (
    <AuthLayout
      title="Page introuvable"
      subtitle="Cette page n’existe pas ou a été déplacée."
      icon={
        <StatusIcon>
          <Compass className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
    >
      <Link to={user ? homePathFor(user) : '/'} className={buttonClass('emphasis', 'lg', 'w-full')}>
        Retour à l’accueil
      </Link>
    </AuthLayout>
  )
}
