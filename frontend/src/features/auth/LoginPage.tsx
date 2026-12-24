import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router'

import { AccessLayout } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Alert } from '@/components/ui/States'
import { api, ApiError } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { loginSchema, type LoginInput } from '@/lib/validation'

import { googleMessage } from './google'
import { GoogleButton } from './GoogleSignIn'

export function LoginPage() {
  const { login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = (location.state as { from?: string; notice?: string } | null)?.from
  const notice = (location.state as { notice?: string } | null)?.notice
  const [error, setError] = useState<ApiError | null>(null)
  const [resent, setResent] = useState(false)
  const [params] = useSearchParams()
  const googleError = googleMessage(params.get('google'))
  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) })

  const onSubmit = handleSubmit(async ({ email, password }) => {
    setError(null)
    try {
      const result = await login(email, password, from)
      if (result.status === 'mfa_required') await navigate('/connexion/verification')
      else if (result.status === 'mfa_enrollment_required') await navigate('/connexion/configurer-mfa')
      // Session ouverte : la garde des pages visiteurs redirige vers la destination.
    } catch (err) {
      if (err instanceof ApiError && err.code === 'account_suspended') {
        await navigate('/compte-suspendu')
        return
      }
      setError(
        err instanceof ApiError ? err : new ApiError(0, 'unknown', 'Une erreur inattendue est survenue.'),
      )
    }
  })

  const resend = async () => {
    await api('/auth/resend-verification', {
      method: 'POST',
      auth: false,
      body: { email: getValues('email') },
    }).catch(() => undefined)
    setResent(true)
  }

  return (
    <AccessLayout
      title="Connexion"
      subtitle="Accédez à votre espace IOLTY."
      switchAccount={
        <>
          <span className="hidden sm:inline">Pas encore de compte ?</span>
          <Link to="/inscription" className="text-accent font-semibold hover:underline">
            Créer un compte
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {notice ? <Alert tone="success">{notice}</Alert> : null}
        {googleError && !error ? <Alert>{googleError}</Alert> : null}
        {error ? (
          <Alert tone={error.code === 'email_not_verified' ? 'warning' : 'danger'}>
            {error.message}
            {error.code === 'email_not_verified' ? (
              <span className="mt-2 block">
                {resent ? (
                  'Un nouveau lien vous a été envoyé.'
                ) : (
                  <button type="button" className="font-semibold underline" onClick={() => void resend()}>
                    Renvoyer le lien de vérification
                  </button>
                )}
              </span>
            ) : null}
          </Alert>
        ) : null}
        <Input
          label="Adresse email"
          placeholder="vous@exemple.com"
          type="email"
          autoComplete="username"
          inputMode="email"
          required
          error={errors.email?.message}
          {...register('email')}
        />
        <PasswordInput
          label="Mot de passe"
          autoComplete="current-password"
          required
          error={errors.password?.message}
          {...register('password')}
        />
        <div className="-mt-3 text-right">
          <Link
            to="/mot-de-passe-oublie"
            className="text-footnote text-accent inline-flex items-center font-medium hover:underline max-md:min-h-11"
          >
            Mot de passe oublié ?
          </Link>
        </div>
        <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
          Se connecter
        </Button>
        <GoogleButton />
      </form>
    </AccessLayout>
  )
}
