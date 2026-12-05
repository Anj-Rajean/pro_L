import { ShieldAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Navigate, useNavigate } from 'react-router'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/Button'
import { Checkbox } from '@/components/ui/Checkbox'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { ErrorState } from '@/components/ui/States'
import { useAuth } from '@/lib/auth'
import type { EnrollmentConfirmResponse, MfaSetup } from '@/lib/types'

import { MfaSetupSteps } from './MfaSetupSteps'
import { RecoveryCodesPanel } from './RecoveryCodes'

/** Activation obligatoire de la MFA pendant la connexion (rôles qui l'exigent). */
export function MfaEnrollmentPage() {
  const { challenge, startEnrollment, confirmEnrollment, finishEnrollment } = useAuth()
  const navigate = useNavigate()
  const [setup, setSetup] = useState<MfaSetup | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [result, setResult] = useState<EnrollmentConfirmResponse | null>(null)
  const [saved, setSaved] = useState(false)
  const started = useRef(false)

  useEffect(() => {
    if (challenge?.kind !== 'mfa_enrollment_required' || started.current) return
    started.current = true
    startEnrollment().then(setSetup, setError)
  }, [challenge, startEnrollment])

  if (!result && challenge?.kind !== 'mfa_enrollment_required') return <Navigate to="/connexion" replace />

  if (result) {
    return (
      <AuthLayout
        title="Conservez vos codes de récupération"
        subtitle="Ils vous permettront de vous connecter si vous perdez votre téléphone. Ils ne seront plus jamais affichés."
      >
        <div className="flex flex-col gap-6">
          <RecoveryCodesPanel codes={result.recovery_codes} />
          <Checkbox
            label="J’ai conservé mes codes en lieu sûr."
            checked={saved}
            onChange={(e) => setSaved(e.target.checked)}
          />
          <Button
            size="lg"
            fullWidth
            disabled={!saved}
            onClick={() => {
              finishEnrollment(result)
            }}
          >
            Continuer
          </Button>
        </div>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Activez la double authentification"
      subtitle="Votre rôle exige une vérification en deux étapes pour protéger les comptes et les projets."
      icon={
        <StatusIcon tone="warning">
          <ShieldAlert className="size-7" aria-hidden="true" />
        </StatusIcon>
      }
    >
      {error ? (
        <ErrorState error={error} onRetry={() => void navigate('/connexion', { replace: true })} />
      ) : setup ? (
        <MfaSetupSteps
          setup={setup}
          onConfirm={async (code) => {
            setResult(await confirmEnrollment(code))
          }}
        />
      ) : (
        <PageSkeleton />
      )}
    </AuthLayout>
  )
}
