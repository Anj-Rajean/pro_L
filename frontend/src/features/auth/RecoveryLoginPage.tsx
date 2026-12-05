import { zodResolver } from '@hookform/resolvers/zod'
import { LifeBuoy } from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useNavigate } from 'react-router'
import { z } from 'zod'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Alert } from '@/components/ui/States'
import { useToast } from '@/components/ui/Toast'
import { ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { errorMessage } from '@/lib/forms'
import { recoveryCodeSchema } from '@/lib/validation'

const schema = z.object({ code: recoveryCodeSchema })

export function RecoveryLoginPage() {
  const { status, challenge, verifyRecovery } = useAuth()
  const navigate = useNavigate()
  const { notify } = useToast()
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit, formState } = useForm<z.input<typeof schema>>({
    resolver: zodResolver(schema),
  })

  // Session ouverte : la navigation vers la page demandée est en cours (le défi vient d'être consommé).
  if (status === 'authenticated') return null
  if (challenge?.kind !== 'mfa_required') return <Navigate to="/connexion" replace />

  const onSubmit = handleSubmit(async (values) => {
    setError(null)
    try {
      const session = await verifyRecovery(schema.parse(values).code)
      const left = session.recovery_codes_remaining ?? 0
      notify(`Connexion réussie. Il vous reste ${left} code${left > 1 ? 's' : ''} de récupération.`)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        await navigate('/connexion', { replace: true })
        return
      }
      setError(errorMessage(err))
    }
  })

  return (
    <AuthLayout
      title="Code de récupération"
      subtitle="Saisissez l’un des codes fournis lors de l’activation de la double authentification. Chaque code ne sert qu’une fois."
      icon={
        <StatusIcon tone="warning">
          <LifeBuoy className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
      footer={
        <div className="flex flex-col gap-2">
          <Link to="/connexion/verification" className="text-accent font-semibold hover:underline">
            Utiliser plutôt l’application
          </Link>
          <span className="text-footnote text-label-3">
            Plus aucun code ? Contactez un administrateur IOLTY pour une récupération sécurisée.
          </span>
        </div>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {error ? <Alert>{error}</Alert> : null}
        <Input
          label="Code de récupération"
          placeholder="XXXXX-XXXXX"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          className="font-mono"
          error={formState.errors.code?.message}
          {...register('code')}
        />
        <Button type="submit" size="lg" fullWidth loading={formState.isSubmitting}>
          Se connecter
        </Button>
      </form>
    </AuthLayout>
  )
}
