/**
 * Connexion Google : bouton (affiché seulement si le serveur l'a configurée), messages de retour
 * et page qui échange le ticket à usage unique contre une session ou un défi MFA.
 */
import { useEffect, useRef, useState, type MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router'

import { AuthLayout } from '@/components/layout/AuthLayout'
import { buttonClass } from '@/components/ui/Button'
import { Spinner } from '@/components/ui/Spinner'
import { Alert } from '@/components/ui/States'
import { API_BASE, ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useHashToken } from '@/lib/useHashToken'

import { useProviders } from './google'

interface GoogleButtonProps {
  /** Création de compte : les conditions doivent être acceptées avant de partir chez Google. */
  acceptTerms?: boolean
  /** Version exacte des conditions affichées et acceptées. */
  termsVersionId?: string | undefined
  requireTerms?: boolean
  onTermsMissing?: () => void
}

/** Lien de navigation complet vers l'API (et non un appel fetch) : Google redirige ensuite. */
export function GoogleButton({
  acceptTerms = false,
  termsVersionId,
  requireTerms = false,
  onTermsMissing,
}: GoogleButtonProps) {
  const providers = useProviders()
  if (!providers.data?.google) return null
  const href = `${API_BASE}/auth/google/start${acceptTerms ? `?accept_terms=true${termsVersionId ? `&terms_version_id=${termsVersionId}` : ''}` : ''}`
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (requireTerms && !acceptTerms) {
      event.preventDefault()
      onTermsMissing?.()
    }
  }
  return (
    <div className="flex flex-col gap-4">
      <div className="text-footnote text-label-3 flex items-center gap-3" aria-hidden="true">
        <span className="bg-separator h-px flex-1" />
        ou
        <span className="bg-separator h-px flex-1" />
      </div>
      <a href={href} onClick={onClick} className={buttonClass('secondary', 'lg', 'w-full')}>
        Continuer avec Google
      </a>
    </div>
  )
}

/** Retour de Google : `/connexion/google#token=…` (le fragment n'est jamais envoyé au serveur). */
export function GoogleCallbackPage() {
  const ticket = useHashToken()
  const { loginWithGoogle } = useAuth()
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(ticket ? null : 'Lien de connexion invalide.')
  const started = useRef(false)

  useEffect(() => {
    if (!ticket || started.current) return
    started.current = true
    loginWithGoogle(ticket)
      .then(async (result) => {
        if (result.status === 'mfa_required') await navigate('/connexion/verification', { replace: true })
        else if (result.status === 'mfa_enrollment_required')
          await navigate('/connexion/configurer-mfa', { replace: true })
        // Session ouverte : la garde des pages visiteurs redirige vers l'espace.
      })
      .catch(async (err: unknown) => {
        if (err instanceof ApiError && err.code === 'account_unavailable') {
          await navigate('/compte-suspendu', { replace: true })
          return
        }
        setError(err instanceof ApiError ? err.message : 'La connexion avec Google a échoué. Réessayez.')
      })
  }, [ticket, loginWithGoogle, navigate])

  return (
    <AuthLayout title="Connexion avec Google" subtitle="Ouverture de votre session…">
      {error ? (
        <div className="flex flex-col gap-4">
          <Alert>{error}</Alert>
          <Link to="/connexion" className="text-accent font-semibold hover:underline">
            Retour à la connexion
          </Link>
        </div>
      ) : (
        <div className="flex justify-center py-6">
          <Spinner label="Connexion en cours" />
        </div>
      )}
    </AuthLayout>
  )
}
