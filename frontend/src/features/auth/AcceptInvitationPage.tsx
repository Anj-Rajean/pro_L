import { zodResolver } from '@hookform/resolvers/zod'
import { useQuery } from '@tanstack/react-query'
import { CheckCircle2, MailX } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { Button, buttonClass } from '@/components/ui/Button'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { PageSkeleton } from '@/components/ui/Skeleton'
import { Alert } from '@/components/ui/States'
import { useLegalDocument } from '@/features/legal/queries'
import { TermsField } from '@/features/legal/TermsField'
import { api, ApiError } from '@/lib/api'
import { applyApiErrors, errorMessage } from '@/lib/forms'
import { formatDateTime } from '@/lib/format'
import type { InvitationPreview } from '@/lib/types'
import { useHashToken } from '@/lib/useHashToken'
import {
  acceptTermsSchema,
  nameSchema,
  newPasswordFields,
  normalizePhone,
  phoneSchema,
} from '@/lib/validation'
import type { z } from 'zod'

import { Input } from '@/components/ui/Input'

const schemaFor = (termsRequired: boolean) =>
  newPasswordFields({
    first_name: nameSchema,
    last_name: nameSchema,
    phone: phoneSchema,
    accept_terms: acceptTermsSchema(termsRequired),
  })
type Values = z.input<ReturnType<typeof schemaFor>>
const FIELDS = ['first_name', 'last_name', 'phone', 'password', 'password_confirm', 'accept_terms'] as const

export function AcceptInvitationPage() {
  const token = useHashToken()
  const [done, setDone] = useState(false)
  const [general, setGeneral] = useState<string | null>(null)
  const terms = useLegalDocument('terms')
  const schema = schemaFor(terms.data !== null)
  const preview = useQuery({
    queryKey: ['invitation', token],
    queryFn: () => api<InvitationPreview>(`/auth/invitations/${token ?? ''}`, { auth: false }),
    enabled: !!token,
  })
  const { register, handleSubmit, control, setError, setValue, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { accept_terms: false, phone: '' },
    values: preview.data
      ? {
          first_name: preview.data.first_name,
          last_name: preview.data.last_name,
          phone: '',
          password: '',
          password_confirm: '',
          accept_terms: false,
        }
      : undefined,
    resetOptions: { keepDirtyValues: true },
    mode: 'onTouched',
  })

  const strength = useWatch({ control, name: 'password' })

  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    try {
      const parsed = schema.parse(values)
      await api('/auth/invitations/accept', {
        method: 'POST',
        auth: false,
        body: {
          token,
          ...parsed,
          phone: normalizePhone(parsed.phone),
          terms_version_id: terms.data?.id ?? null,
        },
      })
      setDone(true)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'terms_outdated') {
        setValue('accept_terms', false)
        await terms.refetch()
      }
      setGeneral(applyApiErrors(error, setError, FIELDS))
    }
  })

  if (!token || preview.isError) {
    return (
      <AuthLayout
        title="Invitation indisponible"
        subtitle={preview.isError ? errorMessage(preview.error) : 'Ce lien d’invitation est incomplet.'}
        icon={
          <StatusIcon tone="danger">
            <MailX className="size-7" aria-hidden="true" />
          </StatusIcon>
        }
      >
        <p className="text-body text-label-2 text-center">
          Demandez à un administrateur IOLTY de vous renvoyer une invitation.
        </p>
      </AuthLayout>
    )
  }
  if (done) {
    return (
      <AuthLayout
        title="Compte créé"
        subtitle="Connectez-vous pour terminer la configuration de votre compte."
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
  if (!preview.data) {
    return (
      <AuthLayout title="Invitation">
        <PageSkeleton />
      </AuthLayout>
    )
  }
  const invitation = preview.data
  return (
    <AuthLayout
      title={`Bienvenue, ${invitation.first_name}`}
      subtitle={
        <>
          Vous êtes invité(e) à rejoindre IOLTY en tant que <strong>{invitation.role_name}</strong>.
        </>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        <Alert tone="info">
          Compte : <strong>{invitation.email}</strong>
          <br />
          Invitation valable jusqu’au {formatDateTime(invitation.expires_at)}.
        </Alert>
        {general ? <Alert>{general}</Alert> : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Prénom"
            autoComplete="given-name"
            required
            error={formState.errors.first_name?.message}
            {...register('first_name')}
          />
          <Input
            label="Nom"
            autoComplete="family-name"
            required
            error={formState.errors.last_name?.message}
            {...register('last_name')}
          />
        </div>
        <Input
          label="Téléphone"
          type="tel"
          autoComplete="tel"
          hint="Facultatif"
          error={formState.errors.phone?.message}
          {...register('phone')}
        />
        <PasswordInput
          label="Choisissez un mot de passe"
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
        <TermsField
          terms={terms}
          error={formState.errors.accept_terms?.message}
          {...register('accept_terms')}
        />
        <Button type="submit" size="lg" fullWidth loading={formState.isSubmitting}>
          Créer mon compte
        </Button>
      </form>
    </AuthLayout>
  )
}
