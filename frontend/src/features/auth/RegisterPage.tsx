import { zodResolver } from '@hookform/resolvers/zod'
import { MailCheck } from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link, useSearchParams } from 'react-router'

import { AuthLayout, StatusIcon } from '@/components/layout/AuthLayout'
import { Button } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { PasswordInput } from '@/components/ui/PasswordInput'
import { Alert } from '@/components/ui/States'
import { useLegalDocument } from '@/features/legal/queries'
import { TermsField } from '@/features/legal/TermsField'
import { api, ApiError } from '@/lib/api'
import { applyApiErrors } from '@/lib/forms'
import { normalizePhone, registerSchemaFor, type RegisterInput } from '@/lib/validation'

import { googleMessage } from './google'
import { GoogleButton } from './GoogleSignIn'

const FIELDS = [
  'email',
  'first_name',
  'last_name',
  'phone',
  'password',
  'password_confirm',
  'accept_terms',
] as const

export function RegisterPage() {
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [general, setGeneral] = useState<string | null>(null)
  const terms = useLegalDocument('terms')
  const schema = registerSchemaFor(terms.data !== null)
  const {
    register,
    handleSubmit,
    control,
    setError,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(schema),
    defaultValues: { accept_terms: false, phone: '' },
    mode: 'onTouched',
  })

  const strength = useWatch({ control, name: 'password' })
  const termsAccepted = useWatch({ control, name: 'accept_terms' })
  const [params] = useSearchParams()
  const [termsMissing, setTermsMissing] = useState(false)
  const googleNotice = googleMessage(params.get('google'))

  const onSubmit = handleSubmit(async (values) => {
    setGeneral(null)
    const parsed = schema.parse(values)
    try {
      await api('/auth/register', {
        method: 'POST',
        auth: false,
        body: { ...parsed, phone: normalizePhone(parsed.phone), terms_version_id: terms.data?.id ?? null },
      })
      setSentTo(parsed.email)
    } catch (error) {
      if (error instanceof ApiError && error.code === 'terms_outdated') {
        // Nouvelle version publiée pendant la saisie : elle doit être lue puis acceptée.
        setValue('accept_terms', false)
        await terms.refetch()
      }
      setGeneral(applyApiErrors(error, setError, FIELDS))
    }
  })

  if (sentTo) {
    return (
      <AuthLayout
        title="Vérifiez votre boîte de réception"
        icon={
          <StatusIcon tone="success">
            <MailCheck className="size-7" aria-hidden="true" />
          </StatusIcon>
        }
        subtitle={
          <>
            Si l’adresse <strong>{sentTo}</strong> peut être utilisée, un lien de confirmation vient de lui
            être envoyé. Il est valable 24 heures.
          </>
        }
        footer={
          <Link to="/connexion" className="text-accent font-semibold hover:underline">
            Retour à la connexion
          </Link>
        }
      >
        <p className="text-footnote text-label-3 text-center">
          Pensez à vérifier vos courriers indésirables.
        </p>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title="Créer un compte"
      subtitle="Suivez votre projet de construction, de la demande à la réception."
      footer={
        <>
          Déjà inscrit ?{' '}
          <Link to="/connexion" className="text-accent font-semibold hover:underline">
            Se connecter
          </Link>
        </>
      }
    >
      <form onSubmit={(e) => void onSubmit(e)} noValidate className="flex flex-col gap-5">
        {general ? <Alert>{general}</Alert> : null}
        {googleNotice ? <Alert tone="warning">{googleNotice}</Alert> : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Input
            label="Prénom"
            autoComplete="given-name"
            required
            error={errors.first_name?.message}
            {...register('first_name')}
          />
          <Input
            label="Nom"
            autoComplete="family-name"
            required
            error={errors.last_name?.message}
            {...register('last_name')}
          />
        </div>
        <Input
          label="Adresse email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          error={errors.email?.message}
          {...register('email')}
        />
        <Input
          label="Téléphone"
          type="tel"
          autoComplete="tel"
          placeholder="034 12 345 67"
          hint="Facultatif"
          error={errors.phone?.message}
          {...register('phone')}
        />
        <PasswordInput
          label="Mot de passe"
          autoComplete="new-password"
          required
          showStrength
          strengthValue={strength}
          hint="12 caractères minimum, avec majuscule, minuscule et chiffre."
          error={errors.password?.message}
          {...register('password')}
        />
        <PasswordInput
          label="Confirmation du mot de passe"
          autoComplete="new-password"
          required
          error={errors.password_confirm?.message}
          {...register('password_confirm')}
        />
        <TermsField terms={terms} error={errors.accept_terms?.message} {...register('accept_terms')} />
        <Button type="submit" size="lg" fullWidth loading={isSubmitting}>
          Créer mon compte
        </Button>
        <GoogleButton
          requireTerms
          acceptTerms={termsAccepted || terms.data === null}
          termsVersionId={terms.data?.id}
          onTermsMissing={() => setTermsMissing(true)}
        />
        {termsMissing && !termsAccepted ? (
          <Alert tone="warning">
            Acceptez d’abord les conditions d’utilisation pour créer votre compte avec Google.
          </Alert>
        ) : null}
      </form>
    </AuthLayout>
  )
}
