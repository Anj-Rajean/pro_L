import { zodResolver } from '@hookform/resolvers/zod'
import { CheckCircle2 } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { Button, buttonClass } from '@/components/ui/Button'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { applyApiErrors } from '@/lib/forms'
import { useHashToken } from '@/lib/useHashToken'
import { newPasswordFields } from '@/lib/validation'

const schema = newPasswordFields({})

export function ResetPasswordPage() {
  const token = useHashToken()
  const [done, setDone] = useState(false)
  const [general, setGeneral] = useState<string | null>(null)
  const { register, handleSubmit, control, setError, formState } = useForm<{
    password: string
    password_confirm: string
  }>({
    resolver: zodResolver(schema),
    mode: 'onTouched',
  })

  const strength = useWatch({ control, name: 'password' })

  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      await api('/auth/reset-password', { method: 'POST', auth: false, body: { token, ...values } })
      setDone(true)
    } catch (error) {
      setGeneral(applyApiErrors(error, setError, ['password', 'password_confirm']))
    }
  })

  if (!token) {
    return (
      <AuthLayout
        title="Lien invalide"
        subtitle="Ce lien de réinitialisation est incomplet ou a déjà été utilisé."
      >
        <Link to="/mot-de-passe-oublie" className={buttonClass('primary', 'lg', 'w-full')}>
          Demander un nouveau lien
        </Link>
      </AuthLayout>
    )
  }
  if (done) {
    return (
      <AuthLayout
        title="Mot de passe modifié"
        subtitle="Par sécurité, toutes vos sessions ont été fermées."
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
      title="Nouveau mot de passe"
      subtitle="Choisissez un mot de passe que vous n’utilisez nulle part ailleurs."
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {general ? (
          <Alert>
            {general}{' '}
            <Link to="/mot-de-passe-oublie" className="font-semibold underline">
              Demander un nouveau lien
            </Link>
          </Alert>
        ) : null}
        <PasswordInput
          label="Nouveau mot de passe"
          autoComplete="new-password"
          required
          showStrength
          strengthValue={strength}
          error={formState.errors.password?.message}
          {...register('password')}
        />
        <PasswordInput
          label="Confirmation"
          autoComplete="new-password"
          required
          error={formState.errors.password_confirm?.message}
          {...register('password_confirm')}
        />
        <Button type="submit" size="lg" fullWidth loading={formState.isSubmitting}>
          Enregistrer
        </Button>
      </form>
    </AuthLayout>
  )
}
