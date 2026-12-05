import { ShieldCheck } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/Button'
import { OTPInput } from '@/components/ui/OTPInput'
import { Alert } from '@/components/ui/States'
import { ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'

export function MfaVerifyPage() {
  const { status, challenge, verifyTotp } = useAuth()
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Session ouverte : la navigation vers la page demandée est en cours (le défi vient d'être consommé).
  if (status === 'authenticated') return null
  if (challenge?.kind !== 'mfa_required') return <Navigate to="/connexion" replace />

  const submit = async (value: string) => {
    if (busy || value.length !== 6) return
    setBusy(true)
    setError(null)
    try {
      await verifyTotp(value)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await navigate('/connexion', { replace: true })
        return
      }
      setError(errorMessage(err))
      setCode('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title="Vérification en deux étapes"
      subtitle="Saisissez le code à 6 chiffres affiché par votre application d’authentification."
      icon={
        <StatusIcon>
          <ShieldCheck className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
      footer={
        <Link to="/connexion/recuperation" className="text-accent font-semibold hover:underline">
          Utiliser un code de récupération
        </Link>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void submit(code)
        }}
        className="flex flex-col gap-6"
      >
        {error ? <Alert>{error}</Alert> : null}
        <OTPInput
          value={code}
          onChange={setCode}
          onComplete={(v) => void submit(v)}
          error={error ? ' ' : undefined}
          focusOnMount
          disabled={busy}
        />
        <Button type="submit" size="lg" fullWidth loading={busy} disabled={code.length !== 6}>
          Vérifier
        </Button>
      </form>
    </AuthLayout>
  )
}
