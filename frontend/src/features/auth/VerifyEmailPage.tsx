import { CheckCircle2, Loader2, XCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { buttonClass } from '@/components/ui/Button'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import { useHashToken } from '@/lib/useHashToken'

import { ResendVerificationForm } from './ResendVerificationForm'

type State = { kind: 'loading' } | { kind: 'success' } | { kind: 'error'; message: string }

export function VerifyEmailPage() {
  const token = useHashToken()
  const [state, setState] = useState<State>(
    token ? { kind: 'loading' } : { kind: 'error', message: 'Lien incomplet.' },
  )
  const started = useRef(false)

  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    api('/auth/verify-email', { method: 'POST', auth: false, body: { token } })
      .then(() => setState({ kind: 'success' }))
      .catch((error: unknown) => setState({ kind: 'error', message: errorMessage(error) }))
  }, [token])

  if (state.kind === 'loading') {
    return (
      <AuthLayout
        title="Vérification en cours"
        icon={
          <StatusIcon>
            <Loader2 className="size-7 animate-spin" aria-hidden="true" />
          </StatusIcon>
        }
      >
        <p className="text-body text-label-2 text-center" role="status">
          Merci de patienter…
        </p>
      </AuthLayout>
    )
  }
  if (state.kind === 'success') {
    return (
      <AuthLayout
        title="Adresse confirmée"
        subtitle="Votre compte est activé. Vous pouvez maintenant vous connecter."
        icon={
          <StatusIcon tone="success">
            <CheckCircle2 className="size-7" aria-hidden="true" />
          </StatusIcon>
        }
      >
        <Link to="/connexion" className={buttonClass('primary', 'lg', 'w-full')}>
          Se connecter
        </Link>
      </AuthLayout>
    )
  }
  return (
    <AuthLayout
      title="Lien invalide"
      subtitle={`${state.message} Demandez un nouveau lien ci-dessous.`}
      icon={
        <StatusIcon tone="danger">
          <XCircle className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
      footer={
        <Link to="/connexion" className="text-accent font-semibold hover:underline">
          Retour à la connexion
        </Link>
      }
    >
      <ResendVerificationForm />
    </AuthLayout>
  )
}
