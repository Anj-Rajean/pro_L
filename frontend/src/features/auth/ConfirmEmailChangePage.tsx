import { CheckCircle2, Loader2, XCircle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { buttonClass } from '@/components/ui/Button'
import { api } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'
import { useHashToken } from '@/lib/useHashToken'

export function ConfirmEmailChangePage() {
  const token = useHashToken()
  const { status } = useAuth()
  type State = { kind: 'loading' } | { kind: 'success' } | { kind: 'error'; message: string }
  const [state, setState] = useState<State>(
    token ? { kind: 'loading' } : { kind: 'error', message: 'Lien incomplet.' },
  )
  const started = useRef(false)
  useEffect(() => {
    if (!token || started.current) return
    started.current = true
    api('/users/me/email-change/confirm', { method: 'POST', auth: false, body: { token } }).then(
      () => setState({ kind: 'success' }),
      (error: unknown) => setState({ kind: 'error', message: errorMessage(error) }),
    )
  }, [token])

  const next = status === 'authenticated' ? '/compte/informations' : '/connexion'
  if (state.kind === 'loading') {
    return (
      <AuthLayout
        title="Confirmation en cours"
        icon={
          <StatusIcon>
            <Loader2 className="size-7 animate-spin" aria-hidden="true" />
          </StatusIcon>
        }
      >
        <p role="status" className="text-label-2 text-center">
          Merci de patienter…
        </p>
      </AuthLayout>
    )
  }
  if (state.kind === 'success') {
    return (
      <AuthLayout
        title="Nouvelle adresse confirmée"
        subtitle="Utilisez désormais cette adresse pour vous connecter."
        icon={
          <StatusIcon tone="success">
            <CheckCircle2 className="size-7" aria-hidden="true" />
          </StatusIcon>
        }
      >
        <Link to={next} className={buttonClass('primary', 'lg', 'w-full')}>
          Continuer
        </Link>
      </AuthLayout>
    )
  }
  return (
    <AuthLayout
      title="Lien invalide"
      subtitle={state.message}
      icon={
        <StatusIcon tone="danger">
          <XCircle className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
    >
      <Link to={next} className={buttonClass('secondary', 'lg', 'w-full')}>
        Retour
      </Link>
    </AuthLayout>
  )
}
