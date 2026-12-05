import { zodResolver } from '@hookform/resolvers/zod'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { z } from 'zod'

import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Alert } from '@/components/ui/States'
import { api } from '@/lib/api'
import { errorMessage } from '@/lib/forms'
import { emailSchema } from '@/lib/validation'

const schema = z.object({ email: emailSchema })

export function ResendVerificationForm() {
  const [message, setMessage] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null)
  const { register, handleSubmit, formState } = useForm<z.input<typeof schema>>({
    resolver: zodResolver(schema),
  })
  const onSubmit = handleSubmit(async ({ email }) => {
    try {
      const result = await api<{ message: string }>('/auth/resend-verification', {
        method: 'POST',
        auth: false,
        body: { email },
      })
      setMessage({ tone: 'success', text: result.message })
    } catch (error) {
      setMessage({ tone: 'danger', text: errorMessage(error) })
    }
  })
  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-4">
      {message ? <Alert tone={message.tone}>{message.text}</Alert> : null}
      <Input
        label="Adresse email"
        type="email"
        autoComplete="email"
        required
        error={formState.errors.email?.message}
        {...register('email')}
      />
      <Button type="submit" fullWidth loading={formState.isSubmitting}>
        Renvoyer le lien
      </Button>
    </form>
  )
}
