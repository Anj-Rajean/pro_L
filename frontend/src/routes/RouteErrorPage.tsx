import { AlertTriangle } from 'lucide-react'
import { isRouteErrorResponse, useRouteError } from 'react-router'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/Button'

/** Erreur inattendue de rendu : message générique, aucun détail technique exposé. */
export function RouteErrorPage() {
  const error = useRouteError()
  const notFound = isRouteErrorResponse(error) && error.status === 404
  return (
    <AuthLayout
      bare
      title={notFound ? 'Page introuvable' : 'Une erreur est survenue'}
      subtitle={
        notFound
          ? 'Cette page n’existe pas.'
          : 'Rechargez la page. Si le problème persiste, contactez le support.'
      }
      icon={
        <StatusIcon tone="danger">
          <AlertTriangle className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
    >
      <Button variant="emphasis" fullWidth size="lg" onClick={() => window.location.assign('/')}>
        Retour à l’accueil
      </Button>
    </AuthLayout>
  )
}
