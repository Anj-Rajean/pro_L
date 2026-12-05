import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { z } from 'zod'

import { AuthLayout } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import { emailSchema } from '@/lib/validation'

const schema = z.object({ email: emailSchema })

export function ForgotPasswordPage() {
  const [done, setDone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { register, handleSubmit, formState } = useForm<z.input<typeof schema>>({
    resolver: zodResolver(schema),
  })
  const onSubmit = handleSubmit(async (values) => {
    setError(null)
    try {
      const { email } = schema.parse(values)
      const result = await api<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        auth: false,
        body: { email },
      })
      setDone(result.message)
    } catch (err) {
      setError(errorMessage(err))
    }
  })
  return (
    <AuthLayout
      title="Mot de passe oublié"
      subtitle="Saisissez votre adresse : nous vous enverrons un lien pour choisir un nouveau mot de passe."
      footer={
        <Link to="/connexion" className="text-accent font-semibold hover:underline">
          Retour à la connexion
        </Link>
      }
    >
      {done ? (
        <Alert tone="success" title="Demande enregistrée">
          {done} Le lien est valable 30 minutes.
        </Alert>
      ) : (
        <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
          {error ? <Alert>{error}</Alert> : null}
          <Input
            label="Adresse email"
            type="email"
            autoComplete="email"
            required
            error={formState.errors.email?.message}
            {...register('email')}
          />
          <Button type="submit" size="lg" fullWidth loading={formState.isSubmitting}>
            Envoyer le lien
          </Button>
        </form>
      )}
    </AuthLayout>
  )
}
